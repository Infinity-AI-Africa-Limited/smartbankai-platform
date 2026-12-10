import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCallback, useEffect, useMemo, useState } from "react";
import { QueryClient } from "@tanstack/react-query";
import {
  authScopeKey,
  ownsCustomerSupport,
  useAuth,
} from "../../client/src/_core/hooks/useAuth";

vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: vi.fn(actual.useState),
    useEffect: vi.fn(actual.useEffect),
    useCallback: vi.fn(actual.useCallback),
    useMemo: vi.fn(actual.useMemo),
  };
});
const m = vi.hoisted(() => ({
  client: null as any,
  logout: vi.fn(),
  invalidate: vi.fn(),
  options: [] as any[],
}));
vi.mock("@tanstack/react-query", async original => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => m.client,
}));
vi.mock("@trpc/react-query", () => ({
  getQueryKey: (procedure: string) => [[procedure]],
}));
vi.mock("../../client/src/const", () => ({ getLoginUrl: () => "/test-login" }));
const authKey = [["auth", "me"]];
vi.mock("../../client/src/lib/trpc", () => ({
  trpc: {
    banking: "banking",
    servicing: "servicing",
    useUtils: () => ({
      auth: {
        me: {
          getData: () => m.client.getQueryData([["auth", "me"]]),
          setData: (_input: unknown, data: unknown) =>
            m.client.setQueryData([["auth", "me"]], data),
          invalidate: m.invalidate,
        },
      },
    }),
    auth: {
      me: {
        useQuery: () => ({
          data: m.client.getQueryData([["auth", "me"]]),
          isLoading: false,
          refetch: vi.fn(),
        }),
      },
      logout: {
        useMutation: (options: unknown) => {
          m.options.push(options);
          return { mutateAsync: m.logout, isPending: false };
        },
      },
    },
  },
}));
const actor = { id: 5, role: "user", tenantId: 2, isActive: true };
function mount() {
  const states: unknown[] = [];
  const deps: unknown[][] = [];
  const queued: Array<() => unknown> = [];
  let si = 0,
    ei = 0;
  vi.mocked(useState).mockImplementation(((initial: unknown) => {
    const i = si++;
    if (!(i in states))
      states[i] = typeof initial === "function" ? initial() : initial;
    return [
      states[i],
      (value: unknown) => {
        states[i] = typeof value === "function" ? value(states[i]) : value;
      },
    ];
  }) as typeof useState);
  vi.mocked(useEffect).mockImplementation((effect, dependencies) => {
    const i = ei++;
    if (
      !deps[i] ||
      dependencies?.some((value, j) => !Object.is(value, deps[i][j]))
    ) {
      deps[i] = [...(dependencies ?? [])];
      queued.push(effect);
    }
  });
  vi.mocked(useCallback).mockImplementation(fn => fn);
  vi.mocked(useMemo).mockImplementation(fn => fn());
  return {
    render: () => {
      si = 0;
      ei = 0;
      return useAuth();
    },
    commit: () => {
      const effects = queued.splice(0);
      for (const effect of effects) effect();
    },
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  m.options = [];
  m.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  m.client.setQueryData(authKey, actor);
  m.logout.mockResolvedValue({ success: true });
});
afterEach(() => m.client.clear());

describe("auth access-boundary fence", () => {
  it.each([
    { ...actor, id: 6 },
    { ...actor, role: "analyst" },
    { ...actor, tenantId: 8 },
    { ...actor, isActive: false },
    null,
  ])(
    "gates before effects and removes banking/servicing caches on actor transition %j",
    next => {
      const hook = mount();
      expect(hook.render().scopeReady).toBe(false);
      hook.commit();
      const previous = hook.render();
      expect(previous.scopeReady).toBe(true);
      previous.scopeCommands.set("private-command", {
        message: "Private draft",
      });
      m.client.setQueryData(
        [["servicing", "directory"]],
        "Private directory A"
      );
      m.client.setQueryData(
        [["banking", "case"], { input: "a" }],
        "Private case A"
      );
      m.client.setQueryData([["other"]], "Nonsensitive preference");
      m.client.setQueryData(authKey, next);
      expect(previous.isCurrentScope()).toBe(false); // before ANY consumer render/effect
      const changed = hook.render();
      expect(changed.scopeReady).toBe(false);
      expect(changed.scopeKey).not.toBe(previous.scopeKey);
      expect(changed.scopeCommands.size).toBe(0);
      expect(m.client.getQueryData([["servicing", "directory"]])).toBe(
        "Private directory A"
      );
      hook.commit();
      expect(hook.render().scopeReady).toBe(true);
      expect(
        m.client.getQueryData([["servicing", "directory"]])
      ).toBeUndefined();
      expect(
        m.client.getQueryData([["banking", "case"], { input: "a" }])
      ).toBeUndefined();
      expect(m.client.getQueryData([["other"]])).toBe(
        "Nonsensitive preference"
      );
      expect(m.client.getQueryData(authKey)).toEqual(next);
    }
  );
  it("cancels and detaches an old in-flight read so its late response cannot populate the new scope", async () => {
    const hook = mount();
    hook.render();
    hook.commit();
    hook.render();
    let aborted = false;
    let resolve!: (value: string) => void;
    const running = m.client
      .fetchQuery({
        queryKey: [["servicing", "directory"]],
        queryFn: ({ signal }: { signal: AbortSignal }) => {
          signal.addEventListener("abort", () => {
            aborted = true;
          });
          return new Promise<string>(done => {
            resolve = done;
          });
        },
      })
      .catch(() => undefined);
    m.client.setQueryData(authKey, { ...actor, tenantId: 8 });
    expect(hook.render().scopeReady).toBe(false);
    hook.commit();
    expect(aborted).toBe(true);
    resolve("Late private directory A");
    await running;
    expect(m.client.getQueryData([["servicing", "directory"]])).toBeUndefined();
  });
  it("rejects a late legacy banking case cache callback belonging to the old actor", () => {
    const hook = mount();
    hook.render();
    hook.commit();
    hook.render();
    m.client.setQueryData(authKey, { ...actor, tenantId: 8 });
    hook.render();
    hook.commit();
    hook.render();
    const key = [["banking", "case"], { input: { caseId: "existing-case" } }];
    m.client.setQueryData(key, { userId: 5, tenantId: 2, version: 4 });
    expect(m.client.getQueryData(key)).toBeUndefined();
    m.client.setQueryData(key, { userId: 5, tenantId: 8, version: 1 });
    expect(m.client.getQueryData(key)).toMatchObject({ tenantId: 8 });
  });
  it("never revives A's old callback after A → B → A, but ignores display-name changes", () => {
    const hook = mount();
    hook.render();
    hook.commit();
    const a = hook.render();
    m.client.setQueryData(authKey, {
      ...actor,
      name: "Different display name",
    });
    expect(hook.render().scopeReady).toBe(true);
    expect(a.isCurrentScope()).toBe(true);
    m.client.setQueryData(authKey, { ...actor, tenantId: 8 });
    hook.render();
    hook.commit();
    m.client.setQueryData(authKey, actor);
    const again = hook.render();
    hook.commit();
    expect(again.scopeKey).not.toBe(a.scopeKey);
    expect(a.isCurrentScope()).toBe(false);
    expect(hook.render().isCurrentScope()).toBe(true);
  });
  it("keeps prompt non-replayed logout semantics on offline errors and clears auth locally", async () => {
    const hook = mount();
    hook.render();
    hook.commit();
    const auth = hook.render();
    m.logout.mockRejectedValueOnce(new Error("offline"));
    await expect(auth.logout()).rejects.toThrow("offline");
    expect(m.client.getQueryData(authKey)).toBe(null);
    expect(m.invalidate).toHaveBeenCalledTimes(1);
    expect(
      m.options.every(
        options => options.networkMode === "always" && options.retry === false
      )
    ).toBe(true);
  });
  it("does not clear a newly authenticated actor when an older logout response is late", async () => {
    const hook = mount();
    hook.render();
    hook.commit();
    const auth = hook.render();
    m.logout.mockImplementationOnce(async () => {
      m.client.setQueryData(authKey, { ...actor, id: 99 });
    });
    await auth.logout();
    expect(m.client.getQueryData(authKey)).toMatchObject({ id: 99 });
    expect(m.invalidate).not.toHaveBeenCalled();
  });
});

describe("customer support effective tenant ownership", () => {
  const request = { kind: "support", customerUserId: 5, tenantId: 0 };
  it("keeps scope zero exclusive to tenantless owner/admin own support", () => {
    expect(
      ownsCustomerSupport(
        { ...actor, tenantId: null, role: "platform_owner" },
        request
      )
    ).toBe(true);
    expect(
      ownsCustomerSupport({ ...actor, tenantId: null, role: "admin" }, request)
    ).toBe(true);
    expect(ownsCustomerSupport({ ...actor, tenantId: null }, request)).toBe(
      false
    );
    expect(ownsCustomerSupport(actor, request)).toBe(false);
    expect(
      ownsCustomerSupport(
        { ...actor, tenantId: null, role: "platform_owner", isActive: false },
        request
      )
    ).toBe(false);
    expect(
      ownsCustomerSupport(
        { ...actor, tenantId: null, role: "platform_owner" },
        { ...request, customerUserId: 99 }
      )
    ).toBe(false);
  });
  it("rejects the same user's old-tenant record and distinguishes inactive membership in the auth key", () => {
    expect(ownsCustomerSupport(actor, { ...request, tenantId: 2 })).toBe(true);
    expect(
      ownsCustomerSupport(
        { ...actor, tenantId: 8 },
        { ...request, tenantId: 2 }
      )
    ).toBe(false);
    expect(authScopeKey(actor)).not.toBe(
      authScopeKey({ ...actor, isActive: false })
    );
  });
});
