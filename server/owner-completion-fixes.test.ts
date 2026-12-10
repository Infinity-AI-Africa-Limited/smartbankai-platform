import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isValidElement,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  auditEventDestination,
  ownerReasonError,
  ownerRequestDestination,
  validReason,
} from "../client/src/components/owner/model";
import { safeServiceText, type ServiceRequest } from "../shared/servicing";

vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return { ...actual, useState: vi.fn(actual.useState) };
});
const mocks = vi.hoisted(() => {
  const mutation = () => ({
    isPending: false,
    isError: false,
    error: null as null | { data: { code: string }; message?: string },
    mutate: vi.fn(),
    reset: vi.fn(),
  });
  return {
    user: {
      id: 9,
      tenantId: null as number | null,
      role: "platform_owner",
      isActive: true,
    },
    requests: [] as ServiceRequest[],
    version: 3,
    events: [] as Array<{
      id: string;
      action: string;
      createdAt: number;
      tenantId: number;
      actorUserId: number;
      requestId: string;
    }>,
    detail: undefined as undefined | { request: ServiceRequest; events: [] },
    create: mutation(),
    change: mutation(),
    save: mutation(),
  };
});
vi.mock("../client/src/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("../client/src/const", () => ({ getLoginUrl: () => "/login" }));
vi.mock("wouter", () => ({
  Link: (props: unknown) => props,
  useSearch: () => "?tenantId=53",
  useLocation: () => ["/billing", vi.fn()],
}));
vi.mock("../client/src/lib/trpc", () => {
  const query = (data: unknown) => ({
    data,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  return {
    trpc: {
      useUtils: () => ({
        servicing: { notifications: { list: { invalidate: vi.fn() } } },
      }),
      tenants: { list: { useQuery: () => query([]) } },
      platform: { stats: { useQuery: () => query({}) } },
      compliance: { auditLogs: { useQuery: () => query([]) } },
      servicing: {
        requests: {
          list: {
            useQuery: () =>
              query({ items: mocks.requests, total: mocks.requests.length }),
          },
          get: { useQuery: () => query(mocks.detail) },
        },
        audit: {
          list: {
            useQuery: () =>
              query({ items: mocks.events, total: mocks.events.length }),
          },
        },
        notifications: {
          list: {
            useQuery: () =>
              query({
                items: [
                  {
                    id: "note-1",
                    requestId: "request-1",
                    readAt: null,
                    title: "Stored note",
                    body: "Stored body",
                    createdAt: 1,
                  },
                ],
                unreadCount: 1,
              }),
          },
          markRead: {
            useMutation: () => ({ isPending: false, mutate: vi.fn() }),
          },
        },
        billing: {
          list: {
            useQuery: () =>
              query({
                totalsMinor: { draft: "100", issued: "0", settled: "0" },
                items: [
                  {
                    id: "invoice-1",
                    tenantId: 53,
                    period: "2026-12",
                    amountMinor: "100",
                    currency: "NGN",
                    status: "draft",
                    version: mocks.version,
                    createdAt: 1,
                    updatedAt: 2,
                  },
                ],
              }),
          },
          create: { useMutation: () => mocks.create },
          transition: { useMutation: () => mocks.change },
        },
        settings: {
          get: {
            useQuery: () =>
              query({
                version: mocks.version,
                reviewThreshold: 50,
                escalationThreshold: 80,
                inAppEnabled: true,
                source: "sql_prototype",
                updatedAt: 2,
              }),
          },
          save: { useMutation: () => mocks.save },
        },
      },
    },
  };
});
import { ReasonDialog } from "../client/src/components/owner/OwnerUI";
import OwnerInbox from "../client/src/components/owner/OwnerInbox";
import OwnerAudit from "../client/src/components/owner/OwnerAudit";
import OwnerSettings from "../client/src/components/owner/OwnerSettings";
import Dashboard from "../client/src/pages/Dashboard";
import Billing from "../client/src/pages/Billing";

type Node = ReactElement<Record<string, any>>;
function elements(tree: ReactNode): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(elements);
  if (!isValidElement(tree)) return [];
  const node = tree as Node;
  return [node, ...elements(node.props.children)];
}
function text(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(text).join(" ");
  if (isValidElement(tree)) return text((tree as Node).props.children);
  return typeof tree === "string" || typeof tree === "number"
    ? String(tree)
    : "";
}
function find(tree: ReactNode, predicate: (node: Node) => boolean): Node {
  const node = elements(tree).find(predicate);
  if (!node) throw new Error(`Missing element in ${text(tree).slice(0, 500)}`);
  return node;
}
const button = (tree: ReactNode, label: string) =>
  find(
    tree,
    node =>
      text(node.props.children) === label &&
      typeof node.props.onClick === "function"
  );
const textarea = (tree: ReactNode) =>
  find(tree, node => node.type === "textarea");
const links = (tree: ReactNode) =>
  elements(tree).filter(node => typeof node.props.href === "string");
const invoke = (node: Node) =>
  (node.type as (props: any) => ReactNode)(node.props);
function mount(component: () => ReactNode) {
  const states: unknown[] = [];
  return () => {
    let index = 0;
    vi.mocked(useState).mockImplementation(((initial: unknown) => {
      const slot = index++;
      if (!(slot in states))
        states[slot] = typeof initial === "function" ? initial() : initial;
      return [
        states[slot],
        (next: unknown) => {
          states[slot] = typeof next === "function" ? next(states[slot]) : next;
        },
      ];
    }) as typeof useState);
    return component();
  };
}
function request(overrides: Partial<ServiceRequest> = {}): ServiceRequest {
  return {
    id: "request-1",
    reference: "SR-PREVIEW",
    tenantId: 0,
    customerUserId: 9,
    kind: "support",
    subject: "Owned sample support",
    description: "Internal sample support only",
    status: "open",
    assignedToUserId: null,
    version: 3,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.user = {
    id: 9,
    tenantId: null,
    role: "platform_owner",
    isActive: true,
  };
  mocks.requests = [];
  mocks.version = 3;
  mocks.events = [];
  mocks.detail = undefined;
  for (const mutation of [mocks.create, mocks.change, mocks.save]) {
    mutation.isPending = false;
    mutation.isError = false;
    mutation.error = null;
    mutation.reset.mockImplementation(() => {
      mutation.isError = false;
      mutation.error = null;
    });
  }
});
afterEach(async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  vi.mocked(useState).mockImplementation(actual.useState);
});

describe("owner support destinations for development scope zero", () => {
  it("returns an explicitly customer-preview-only route only for owned support", () => {
    expect(ownerRequestDestination(request(), mocks.user)).toEqual({
      href: "/banking/support?requestId=request-1",
      label: "Open owned customer-preview-only support (not a staff workflow)",
    });
  });
  it.each([
    [{ customerUserId: 17 }, {}],
    [{ kind: "fraud_review" as const }, {}],
    [{}, { tenantId: 53 }],
    [{}, { isActive: false }],
    [{}, { role: "user" }],
  ])(
    "does not invent an owned route for mismatched ownership or scope",
    (record, actor) => {
      const destination = ownerRequestDestination(request(record), {
        ...mocks.user,
        ...actor,
      });
      expect(destination.href).toBeUndefined();
      expect(destination.label).toContain("unavailable");
      expect(destination.label).toContain("No staff workflow for scope 0");
    }
  );
  it("does not infer ownership from an audit actor or a request ID", () => {
    const event = {
      action: "request_created",
      tenantId: 0,
      requestId: "request-1",
      actorUserId: 9,
    };
    expect(auditEventDestination(event).href).toBeUndefined();
    expect(auditEventDestination(event).label).toContain(
      "ownership is unverified"
    );
    expect(
      ownerRequestDestination({ id: "request-1", tenantId: 0 }, mocks.user).href
    ).toBeUndefined();
    expect(ownerRequestDestination(request()).href).toBeUndefined();
  });
  it("preserves real tenant routing and encodes request IDs", () => {
    expect(
      ownerRequestDestination(request({ tenantId: 53, id: "id&next=bad" })).href
    ).toBe(
      "/tenant/workspace?tab=support&requestId=id%26next%3Dbad&tenantId=53"
    );
    expect(
      ownerRequestDestination(request({ id: "id&next=bad" }), mocks.user).href
    ).toBe("/banking/support?requestId=id%26next%3Dbad");
  });
  it.each([-1, NaN, 0.5, 2147483648])(
    "never defaults invalid scope %s to an unscoped staff route",
    tenantId => {
      expect(
        ownerRequestDestination(request({ tenantId }), mocks.user).href
      ).toBeUndefined();
    }
  );
  it("dashboard renders the owned preview link and unavailable text for another owner's scope-zero support", () => {
    mocks.requests = [request(), request({ id: "other", customerUserId: 17 })];
    const overview = (Dashboard() as Node).props.children as Node;
    const tree = mount(() => invoke(overview))();
    expect(
      links(tree).some(
        node => node.props.href === "/banking/support?requestId=request-1"
      )
    ).toBe(true);
    expect(
      links(tree).some(
        node =>
          node.props.href.includes("tenantId=0") ||
          node.props.href.includes("requestId=other")
      )
    ).toBe(false);
    expect(text(tree)).toContain(
      "customer-preview-only support (not a staff workflow)"
    );
    expect(text(tree)).toContain("ownership is unverified or not yours");
  });
  it("inbox uses the same preview destination and never advertises a scope-zero staff handoff", () => {
    mocks.detail = { request: request(), events: [] };
    const render = mount(OwnerInbox);
    button(render(), "Open linked request").props.onClick();
    let tree = render();
    expect(links(tree).map(node => node.props.href)).toContain(
      "/banking/support?requestId=request-1"
    );
    expect(text(tree)).toContain("not a staff workflow");
    mocks.detail = { request: request({ customerUserId: 17 }), events: [] };
    tree = render();
    expect(links(tree)).toHaveLength(0);
    expect(text(tree)).toContain("support unavailable");
  });
  it("audit renders honest unavailability when event metadata cannot prove ownership", () => {
    mocks.events = [
      {
        id: "event-1",
        requestId: "request-1",
        action: "request_created",
        tenantId: 0,
        actorUserId: 9,
        createdAt: 1,
      },
    ];
    const tree = mount(() => OwnerAudit({}))();
    expect(links(tree)).toHaveLength(0);
    expect(text(tree)).toContain("Customer-preview-only support unavailable");
    expect(text(tree)).not.toContain("owned directory metadata only");
  });
});

describe("owner reason validation and outcome-aware review", () => {
  it("keeps an in-flight command locked even when a previous validation error exists", () => {
    const confirm = vi.fn();
    const correction = vi.fn();
    const props = {
      title: "Review",
      open: true,
      pending: false,
      error: false,
      safeErrorCode: "BAD_REQUEST",
      onValidationCorrection: correction,
      onClose: vi.fn(),
      onConfirm: confirm,
      children: null,
    };
    const render = mount(() => ReasonDialog(props));
    textarea(render()).props.onChange({
      target: { value: "Internal sample audit reason" },
    });
    button(render(), "Review change").props.onClick();
    button(render(), "Confirm reviewed change").props.onClick();
    props.pending = true;
    props.error = true;
    const tree = render();
    expect(button(tree, "Edit reason").props.disabled).toBe(true);
    expect(button(tree, "Saving…").props.disabled).toBe(true);
    button(tree, "Edit reason").props.onClick();
    button(tree, "Saving…").props.onClick();
    expect(correction).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledOnce();
  });
  it.each([
    "Contact test@example.invalid please",
    "Reference 1234-5678-9012 needs review",
    "Please inspect password=unsafe",
    "Please inspect bearer secretvalue",
    "Review this \u0001 control character",
    "short",
    "x".repeat(501),
  ])(
    "matches shared safeServiceText and blocks unsafe reasons before both stages",
    reason => {
      expect(validReason(reason)).toBe(
        safeServiceText(8, 500).safeParse(reason).success
      );
      expect(validReason(reason)).toBe(false);
      const confirm = vi.fn();
      const render = mount(() =>
        ReasonDialog({
          title: "Review",
          open: true,
          pending: false,
          onClose: vi.fn(),
          onConfirm: confirm,
          children: null,
        })
      );
      textarea(render()).props.onChange({ target: { value: reason } });
      let tree = render();
      expect(text(tree)).toContain(ownerReasonError(reason));
      expect(ownerReasonError(reason)!.length).toBeLessThanOrEqual(160);
      expect(button(tree, "Review change").props.disabled).toBe(true);
      button(tree, "Review change").props.onClick();
      tree = render();
      expect(text(tree)).not.toContain("Confirm reviewed change");
      expect(confirm).not.toHaveBeenCalled();
    }
  );
  it("shows a safe email field error that can be corrected before any submission", () => {
    const confirm = vi.fn();
    const render = mount(() =>
      ReasonDialog({
        title: "Review",
        open: true,
        pending: false,
        onClose: vi.fn(),
        onConfirm: confirm,
        children: null,
      })
    );
    textarea(render()).props.onChange({
      target: { value: "Contact test@example.invalid please" },
    });
    expect(text(render())).toContain(
      "Do not include personal email addresses."
    );
    expect(confirm).not.toHaveBeenCalled();
    textarea(render()).props.onChange({
      target: { value: "  Internal sample correction only  " },
    });
    button(render(), "Review change").props.onClick();
    button(render(), "Confirm reviewed change").props.onClick();
    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      "Internal sample correction only"
    );
  });
  it.each([undefined, "INTERNAL_SERVER_ERROR", "TIMEOUT", "CONFLICT"])(
    "freezes the reviewed reason for unknown/non-validation outcome %s",
    code => {
      const confirm = vi.fn();
      const props = {
        title: "Review",
        open: true,
        pending: false,
        error: false,
        safeErrorCode: code,
        onClose: vi.fn(),
        onConfirm: confirm,
        children: null,
      };
      const render = mount(() => ReasonDialog(props));
      textarea(render()).props.onChange({
        target: { value: "Original internal sample reason" },
      });
      button(render(), "Review change").props.onClick();
      button(render(), "Confirm reviewed change").props.onClick();
      props.error = true;
      let tree = render();
      expect(button(tree, "Edit reason").props.disabled).toBe(true);
      expect(textarea(tree).props.disabled).toBe(true);
      textarea(tree).props.onChange({
        target: { value: "Changed reason must not be sent" },
      });
      button(tree, "Edit reason").props.onClick();
      tree = render();
      button(tree, "Confirm reviewed change").props.onClick();
      expect(confirm.mock.calls.map(call => call[0])).toEqual([
        "Original internal sample reason",
        "Original internal sample reason",
      ]);
    }
  );
  it("unlocks definite server validation rejection only through explicit correction and renewed review", () => {
    const confirm = vi.fn();
    const props = {
      title: "Review",
      open: true,
      pending: false,
      error: false,
      safeErrorCode: "BAD_REQUEST",
      onClose: vi.fn(),
      onConfirm: confirm,
      children: null,
      onValidationCorrection: vi.fn(() => {
        props.error = false;
      }),
    };
    const render = mount(() => ReasonDialog(props));
    textarea(render()).props.onChange({
      target: { value: "Original internal sample reason" },
    });
    button(render(), "Review change").props.onClick();
    button(render(), "Confirm reviewed change").props.onClick();
    props.error = true;
    let tree = render();
    expect(text(tree)).toContain("rejected this change as invalid");
    expect(button(tree, "Edit reason").props.disabled).toBe(false);
    expect(button(tree, "Confirm reviewed change").props.disabled).toBe(true);
    button(tree, "Edit reason").props.onClick();
    tree = render();
    expect(textarea(tree).props.disabled).toBe(false);
    expect(props.onValidationCorrection).toHaveBeenCalledOnce();
    textarea(tree).props.onChange({
      target: { value: "Corrected internal sample reason" },
    });
    button(render(), "Review change").props.onClick();
    button(render(), "Confirm reviewed change").props.onClick();
    expect(confirm.mock.calls.map(call => call[0])).toEqual([
      "Original internal sample reason",
      "Corrected internal sample reason",
    ]);
  });
});

describe("owner ReasonDialog callers retain or renew command identities correctly", () => {
  function billingRender() {
    const ledger = invoke((Billing() as Node).props.children as Node);
    const scoped = find(
      ledger,
      node =>
        typeof node.type === "function" && node.type.name === "ScopedLedger"
    );
    return mount(() => invoke(scoped));
  }
  function settingsRender() {
    const scoped = OwnerSettings({ tenantId: 53 }) as Node;
    return mount(() => invoke(scoped));
  }
  it.each(["billing", "settings"] as const)(
    "%s preserves retry payload/version/key and renews key only for validation correction",
    area => {
      const mutation = area === "billing" ? mocks.change : mocks.save;
      const render = area === "billing" ? billingRender() : settingsRender();
      let tree = render();
      button(
        tree,
        area === "billing" ? "Review issue" : "Edit prototype preferences"
      ).props.onClick();
      tree = render();
      if (area === "settings") {
        find(tree, node => node.type === "form").props.onSubmit({
          preventDefault: vi.fn(),
        });
        tree = render();
      }
      let dialog = find(tree, node => node.type === ReasonDialog);
      const originalMountKey = dialog.key;
      dialog.props.onConfirm("Original internal sample reason");
      const first = mutation.mutate.mock.calls[0][0];
      mutation.isError = true;
      mutation.error = {
        data: { code: "TIMEOUT" },
        message: "PRIVATE_SERVER_DIAGNOSTIC",
      };
      mocks.version = 4; // A refetch must not rebase an unresolved command.
      dialog = find(render(), node => node.type === ReasonDialog);
      expect(dialog.props.safeErrorCode).toBe("TIMEOUT");
      dialog.props.onConfirm("Original internal sample reason");
      expect(mutation.mutate.mock.calls[1][0]).toEqual(first);
      expect(first.expectedVersion).toBe(3);
      mutation.error = {
        data: { code: "BAD_REQUEST" },
        message: "PRIVATE_SERVER_DIAGNOSTIC",
      };
      dialog = find(render(), node => node.type === ReasonDialog);
      expect(dialog.props.safeErrorCode).toBe("BAD_REQUEST");
      dialog.props.onValidationCorrection();
      dialog = find(render(), node => node.type === ReasonDialog);
      expect(dialog.key).toBe(originalMountKey);
      expect(dialog.props.error).toBe(false);
      dialog.props.onConfirm("Corrected internal sample reason");
      const corrected = mutation.mutate.mock.calls[2][0];
      expect(corrected.idempotencyKey).not.toBe(first.idempotencyKey);
      expect(corrected.expectedVersion).toBe(first.expectedVersion);
      expect(corrected.reason).toBe("Corrected internal sample reason");
      expect({
        ...corrected,
        reason: first.reason,
        idempotencyKey: first.idempotencyKey,
      }).toEqual(first);
    }
  );
});
