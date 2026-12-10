import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  search: "",
  auth: {
    user: null as null | { role: string; isActive: boolean },
    loading: false,
    error: null as Error | null,
    refresh: vi.fn(),
  },
  protectedRender: vi.fn(),
  tenantRead: vi.fn(),
}));
vi.mock("../client/src/_core/hooks/useAuth", () => ({
  useAuth: () => state.auth,
}));
vi.mock("../client/src/lib/trpc", () => ({
  trpc: { tenants: { list: { useQuery: state.tenantRead } } },
}));
vi.mock("../client/src/const", () => ({
  getLoginUrl: () => "https://example.invalid/login",
}));
vi.mock("wouter", () => ({
  Link: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
  }) => React.createElement("a", { href, ...props }, children),
  useSearch: () => state.search,
}));
import { OwnerGate, ReadState } from "../client/src/components/owner/OwnerUI";

function ProtectedChild() {
  state.protectedRender();
  return React.createElement("p", null, "PRIVATE_OWNER_DATA");
}
const renderGate = () =>
  renderToStaticMarkup(
    React.createElement(OwnerGate, {
      children: React.createElement(ProtectedChild),
    })
  );

beforeEach(() => {
  // The production bundler provides JSX runtime; this node-only render test also supports classic JSX transforms.
  vi.stubGlobal("React", React);
  state.search = "";
  state.auth = { user: null, loading: false, error: null, refresh: vi.fn() };
  state.protectedRender.mockClear();
  state.tenantRead.mockClear();
});

afterEach(() => vi.unstubAllGlobals());

describe("owner component gate negative rendering", () => {
  it("does not mount owner children or their queries during authentication loading", () => {
    state.auth.loading = true;
    expect(renderGate()).toContain("Checking owner access");
    expect(state.protectedRender).not.toHaveBeenCalled();
    expect(state.tenantRead).not.toHaveBeenCalled();
  });
  it("does not reveal cached owner content on an auth read error", () => {
    state.auth.user = { role: "platform_owner", isActive: true };
    state.auth.error = new Error("private internal diagnostic");
    const html = renderGate();
    expect(html).toContain("Owner access could not be verified");
    expect(html).not.toContain("private internal diagnostic");
    expect(html).not.toContain("PRIVATE_OWNER_DATA");
    expect(state.protectedRender).not.toHaveBeenCalled();
  });
  it("shows sign-in without computing credentials or mounting owner children", () => {
    expect(renderGate()).toContain("Owner sign-in required");
    expect(state.protectedRender).not.toHaveBeenCalled();
  });
  it.each(["tenant_admin", "analyst", "user"])(
    "denies a signed-in %s without rendering protected UI",
    role => {
      state.auth.user = { role, isActive: true };
      const html = renderGate();
      expect(html).toContain("Owner access required");
      expect(html).not.toContain("PRIVATE_OWNER_DATA");
      expect(state.protectedRender).not.toHaveBeenCalled();
    }
  );
  it.each(["platform_owner", "admin"])("denies inactive %s", role => {
    state.auth.user = { role, isActive: false };
    expect(renderGate()).toContain("Owner access required");
    expect(state.protectedRender).not.toHaveBeenCalled();
  });
  it.each(["platform_owner", "admin"])(
    "renders protected owner children for active %s",
    role => {
      state.auth.user = { role, isActive: true };
      expect(renderGate()).toContain("PRIVATE_OWNER_DATA");
      expect(state.protectedRender).toHaveBeenCalledOnce();
    }
  );
  it.each([
    "tenantId=",
    "tenantId=0",
    "tenantId=-1",
    "tenantId=NaN",
    "tenantId=2147483648",
  ])("does not broaden malformed explicit %s into a global read", search => {
    state.auth.user = { role: "platform_owner", isActive: true };
    state.search = search;
    const html = renderGate();
    expect(html).toContain("Invalid tenant scope");
    expect(html).not.toContain("PRIVATE_OWNER_DATA");
    expect(state.protectedRender).not.toHaveBeenCalled();
    expect(state.tenantRead).not.toHaveBeenCalled();
  });
});

describe("owner SQL read-state truthfulness", () => {
  const render = (
    query: Parameters<typeof ReadState>[0]["query"],
    empty = false
  ) =>
    renderToStaticMarkup(
      React.createElement(ReadState, {
        query,
        empty,
        children: React.createElement("p", null, "STORED_RECORD_ROW"),
      })
    );
  it("does not present stale records as current after SQL read error", () => {
    const html = render({
      isLoading: false,
      isError: true,
      data: [{ id: 1 }],
      refetch: vi.fn(),
    });
    expect(html).toContain("SQL records unavailable");
    expect(html).not.toContain("STORED_RECORD_ROW");
    expect(html).not.toContain("No matching");
  });
  it("distinguishes loading from empty", () => {
    expect(
      render({
        isLoading: true,
        isError: false,
        data: undefined,
        refetch: vi.fn(),
      })
    ).toContain("Loading SQL records");
  });
  it("distinguishes unrequested/unavailable data from successful empty coverage", () => {
    expect(
      render({
        isLoading: false,
        isError: false,
        data: undefined,
        refetch: vi.fn(),
      })
    ).toContain("Records not yet loaded");
    const empty = render(
      { isLoading: false, isError: false, data: [], refetch: vi.fn() },
      true
    );
    expect(empty).toContain("No matching stored records in this coverage");
    expect(empty).not.toContain("STORED_RECORD_ROW");
  });
  it("labels a refreshing stored snapshot instead of claiming live health", () => {
    const html = render({
      isLoading: false,
      isError: false,
      isFetching: true,
      data: [],
      dataUpdatedAt: 1796904000000,
      refetch: vi.fn(),
    });
    expect(html).toContain("displaying last-loaded records");
    expect(html).toContain("Not a live-health assertion");
    expect(html).toContain("STORED_RECORD_ROW");
  });
});
