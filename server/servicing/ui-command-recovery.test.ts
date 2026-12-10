import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isValidElement,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import OperationsWorkspace from "../../client/src/pages/tenant/OperationsWorkspace";

vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: vi.fn(actual.useState),
    useRef: vi.fn(actual.useRef),
  };
});
const m = vi.hoisted(() => ({
  params: new URLSearchParams(
    "tab=support&requestId=00000000-0000-4000-8000-000000000001"
  ),
  create: vi.fn(),
  update: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  setParams: vi.fn(),
  current: true,
  commands: new Map<string, unknown>(),
  scopeKey: "actor-5:tenant-2:user:active:0",
  options: [] as unknown[],
  request: {
    id: "00000000-0000-4000-8000-000000000001",
    tenantId: 2,
    customerUserId: 5,
    reference: "SR-TEST",
    kind: "support",
    subject: "Scoped support request",
    description: "Only synthetic data.",
    status: "open",
    version: 3,
    assignedToUserId: null,
    createdAt: 1,
    updatedAt: 1,
  },
}));
vi.mock("wouter", () => ({
  Link: (props: any) => props.children,
  useSearchParams: () => [m.params, m.setParams],
}));
vi.mock("../../client/src/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: 5, isActive: true },
    scopeKey: m.scopeKey,
    scopeReady: true,
    scopeCommands: m.commands,
    isCurrentScope: () => m.current,
  }),
}));
vi.mock("../../client/src/hooks/useTenantScope", () => ({
  useTenantScope: () => ({
    status: "ready",
    tenantId: 2,
    canManage: true,
    user: { id: 5 },
    href: (value: string) => value,
  }),
}));
vi.mock("../../client/src/components/operations/OperationsUI", () => ({
  OperationsPage: (props: any) => createElement("div", null, props.children),
  TenantScopeBoundary: (props: any) =>
    createElement("div", null, props.children),
  Panel: (props: any) => createElement("section", null, props.children),
  QueryState: () => null,
  inputClass: "test",
  downloadText: vi.fn(),
}));
vi.mock("../../client/src/components/ui/button", () => ({
  Button: (props: any) => createElement("button", props),
}));
vi.mock("../../client/src/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      servicing: { notifications: { list: { invalidate: m.invalidate } } },
    }),
    servicing: {
      requests: {
        list: {
          useQuery: () => ({
            data: { items: [m.request], total: 1, limit: 20, offset: 0 },
            refetch: m.refetch,
          }),
        },
        get: {
          useQuery: () => ({
            data: { request: m.request, events: [] },
            refetch: m.refetch,
          }),
        },
        create: {
          useMutation: (options: unknown) => {
            m.options.push(options);
            return { mutateAsync: m.create, reset: vi.fn() };
          },
        },
        update: {
          useMutation: (options: unknown) => {
            m.options.push(options);
            return { mutateAsync: m.update, reset: vi.fn() };
          },
        },
      },
    },
  },
}));
// JSX is deliberately constructed with createElement because this file is .ts.
import { createElement } from "react";
type Node = ReactElement<Record<string, any>>;
function nodes(tree: ReactNode): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!isValidElement(tree)) return [];
  const node = tree as Node;
  return [node, ...nodes(node.props.children)];
}
function text(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(text).join(" ");
  if (isValidElement(tree)) return text((tree as Node).props.children);
  return typeof tree === "string" || typeof tree === "number"
    ? String(tree)
    : "";
}
function find(tree: ReactNode, match: (node: Node) => boolean) {
  const result = nodes(tree).find(match);
  if (!result) throw new Error(`Missing node: ${text(tree)}`);
  return result;
}
function child(tree: ReactNode, name: string) {
  return find(
    tree,
    node => typeof node.type === "function" && node.type.name === name
  );
}
function invoke(node: Node): ReactNode {
  return (node.type as (props: any) => ReactNode)(node.props);
}
function mount(component: () => ReactNode) {
  const states: any[] = [],
    refs: any[] = [];
  let si = 0,
    ri = 0;
  vi.mocked(useState).mockImplementation(((initial: any) => {
    const index = si++;
    if (!(index in states))
      states[index] = typeof initial === "function" ? initial() : initial;
    return [
      states[index],
      (value: any) => {
        states[index] =
          typeof value === "function" ? value(states[index]) : value;
      },
    ];
  }) as typeof useState);
  vi.mocked(useRef).mockImplementation(
    ((initial: any) => (refs[ri++] ??= { current: initial })) as typeof useRef
  );
  return () => {
    si = 0;
    ri = 0;
    return component();
  };
}
function leaf(name: "CreateRequest" | "RequestDetail") {
  const workspace = invoke(child(OperationsWorkspace({}), "ScopedWorkspace"));
  const queue = mount(() => invoke(child(workspace, "RequestQueue")))();
  const node = child(queue, name);
  return mount(() => invoke(node));
}
function field(tree: ReactNode, label: string) {
  const node = find(
    tree,
    n => n.type === "label" && text(n.props.children).includes(label)
  );
  return find(
    node.props.children,
    n => n.type === "input" || n.type === "textarea"
  );
}
const submit = (tree: ReactNode) =>
  find(tree, node => node.type === "form").props.onSubmit({
    preventDefault() {},
  });
const action = (tree: ReactNode, label: string) =>
  find(
    tree,
    node => !!node.props.onClick && text(node.props.children) === label
  );
beforeEach(() => {
  vi.clearAllMocks();
  m.current = true;
  m.commands.clear();
  m.options = [];
  m.scopeKey = "actor-5:tenant-2:user:active:0";
  m.request = { ...m.request, status: "open", version: 3 };
  m.create.mockRejectedValue(new Error("Lost response"));
  m.update.mockRejectedValue(new Error("Lost response"));
});

describe("operations immutable command recovery", () => {
  it("retains A's key after invalid B and another unresolved valid C, clearing only confirmed C", async () => {
    const render = leaf("CreateRequest");
    field(render(), "Subject").props.onChange({
      target: { value: "Request payload A" },
    });
    field(render(), "Reason / support message").props.onChange({
      target: { value: "Explain this internal prototype record." },
    });
    await submit(render());
    const a = m.create.mock.calls[0][0];
    field(render(), "Subject").props.onChange({ target: { value: "x" } });
    await submit(render());
    expect(m.create).toHaveBeenCalledTimes(1);
    field(render(), "Subject").props.onChange({
      target: { value: "Request payload C" },
    });
    m.create.mockResolvedValueOnce({
      id: m.request.id,
      reference: "SR-C",
      version: 1,
    });
    await submit(render());
    field(render(), "Subject").props.onChange({
      target: { value: "Request payload A" },
    });
    await submit(render());
    expect(m.create.mock.calls[2][0]).toEqual(a);
    expect(
      m.options.every(
        (o: any) => o.retry === false && o.networkMode === "always"
      )
    ).toBe(true);
  });
  it("does not allocate for invalid fields and bounds unresolved keys without evicting A", async () => {
    const render = leaf("CreateRequest");
    const uuid = vi.spyOn(crypto, "randomUUID");
    field(render(), "Subject").props.onChange({ target: { value: "x" } });
    field(render(), "Reason / support message").props.onChange({
      target: { value: "Explain the internal record." },
    });
    await submit(render());
    expect(uuid).not.toHaveBeenCalled();
    for (let i = 0; i < 33; i++) {
      field(render(), "Subject").props.onChange({
        target: { value: `Synthetic request ${i}` },
      });
      await submit(render());
    }
    expect(m.create).toHaveBeenCalledTimes(32);
    field(render(), "Subject").props.onChange({
      target: { value: "Synthetic request 0" },
    });
    await submit(render());
    expect(m.create.mock.calls[32][0]).toEqual(m.create.mock.calls[0][0]);
    uuid.mockRestore();
  });
  it("replays original message/action/version after refetch closes the record", async () => {
    const render = leaf("RequestDetail");
    field(render(), "Reason / customer-support reply").props.onChange({
      target: { value: "Please explain this internal status." },
    });
    await action(render(), "Send reply").props.onClick();
    const original = m.update.mock.calls[0][0];
    m.request = { ...m.request, status: "closed", version: 4 };
    let tree = render();
    expect(text(tree)).toContain("original version");
    // Rendered HTML proves the recovery control remains available on a closed refreshed record.
    expect(renderToStaticMarkup(createElement("div", null, tree))).toContain(
      "Retry original command"
    );
    await action(tree, "Retry original command").props.onClick();
    expect(m.update.mock.calls[1][0]).toEqual(original);
    expect(original).toMatchObject({
      expectedVersion: 3,
      action: "reply",
      message: "Please explain this internal status.",
    });
    expect(Object.isFrozen(original)).toBe(true);
    action(
      render(),
      "Discard unresolved command / review anew"
    ).props.onClick();
    expect(text(render())).not.toContain("Retry original command");
  });
  it("restores a frozen command when the selected request is reopened in the same auth scope", async () => {
    const render = leaf("RequestDetail");
    field(render(), "Reason / customer-support reply").props.onChange({
      target: { value: "Explain this reopened internal record." },
    });
    await action(render(), "Send reply").props.onClick();
    const original = m.update.mock.calls[0][0];
    m.request = { ...m.request, version: 4 };
    const reopened = leaf("RequestDetail");
    await action(reopened(), "Retry original command").props.onClick();
    expect(m.update.mock.calls[1][0]).toEqual(original);
    action(
      reopened(),
      "Discard unresolved command / review anew"
    ).props.onClick();
    expect(m.commands.size).toBe(0);
  });
  it("does not refetch or invalidate from a late old-actor create result", async () => {
    const render = leaf("CreateRequest");
    field(render(), "Subject").props.onChange({
      target: { value: "Internal request" },
    });
    field(render(), "Reason / support message").props.onChange({
      target: { value: "Explain this internal status." },
    });
    m.create.mockImplementationOnce(async () => {
      m.current = false;
      return { id: m.request.id, reference: "Old actor", version: 1 };
    });
    await submit(render());
    expect(m.refetch).not.toHaveBeenCalled();
    expect(m.invalidate).not.toHaveBeenCalled();
    expect(m.setParams).not.toHaveBeenCalled();
    expect(text(render())).not.toContain("Old actor");
  });
  it("keys the operations subtree by actor scope as well as selected tenant", () => {
    const first = child(OperationsWorkspace({}), "ScopedWorkspace");
    m.scopeKey = "actor-6:tenant-2:analyst:active:1";
    const second = child(OperationsWorkspace({}), "ScopedWorkspace");
    expect(first.key).not.toBe(second.key);
  });
});
