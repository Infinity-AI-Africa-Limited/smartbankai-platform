import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Bootstrap } from "../../client/src/components/banking/TaskCards";
import { CustomerServices } from "../../client/src/components/banking/CustomerServices";
import {
  CustomerInbox,
  CustomerSupport,
  supportHref,
} from "../../client/src/components/banking/CustomerSupport";
import { CustomerTransactionDetails } from "../../client/src/components/banking/CustomerTransactionDetails";
import {
  useAskShortcut,
  useCustomerNavigation,
} from "../../client/src/hooks/customer/useCustomerNavigation";
import { SANDBOX_ACCOUNTS } from "./policy";
import { SANDBOX_ACTIVITY } from "./intents";
import type {
  ServiceRequest,
  ServiceEvent,
  Notification,
} from "../../shared/servicing";

vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: vi.fn(actual.useState),
    useRef: vi.fn(actual.useRef),
    useEffect: vi.fn(actual.useEffect),
  };
});
const mocks = vi.hoisted(() => ({
  search: "",
  online: true,
  actor: {
    id: 5,
    name: "Synthetic customer",
    role: "user",
    tenantId: 2,
    isActive: true,
  },
  scopeReady: true,
  currentScope: true,
  commands: new Map<string, unknown>(),
  listInput: vi.fn(),
  inboxInput: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  initialize: vi.fn(),
  save: vi.fn(),
  markRead: vi.fn(),
  invalidate: vi.fn(),
  setData: vi.fn(),
  list: {
    data: { items: [] as ServiceRequest[], total: 0, limit: 50, offset: 0 },
    isLoading: false,
    fetchStatus: "idle",
  },
  thread: {
    data: undefined as
      | { request: ServiceRequest; events: ServiceEvent[] }
      | undefined,
    isLoading: false,
    fetchStatus: "idle",
  },
  directory: {
    data: {
      initialized: false,
      profile: null,
      accounts: [],
      beneficiaries: [],
      drafts: [],
      source: "sql_prototype",
      asOf: 1,
    },
    isLoading: false,
    fetchStatus: "idle",
  },
  inbox: {
    data: { items: [] as Notification[], unreadCount: 0 },
    isLoading: false,
    fetchStatus: "idle",
  },
  mutations: [] as Array<Record<string, unknown>>,
}));
vi.mock("wouter", () => ({
  Link: (props: unknown) => props,
  useSearch: () => mocks.search,
}));
vi.mock("../../client/src/_core/hooks/useAuth", async original => ({
  ...(await original<typeof import("../../client/src/_core/hooks/useAuth")>()),
  useAuth: () => ({
    user: mocks.actor,
    scopeReady: mocks.scopeReady,
    scopeKey: JSON.stringify(mocks.actor),
    scopeCommands: mocks.commands,
    isCurrentScope: () => mocks.currentScope,
  }),
}));
vi.mock("../../client/src/hooks/useBrowserOnline", () => ({
  useBrowserOnline: () => mocks.online,
}));
vi.mock("../../client/src/hooks/useGuidanceMotion", () => ({
  useGuidanceMotion: () => ({
    preference: "system",
    choosePreference: vi.fn(),
  }),
}));
vi.mock("../../client/src/components/banking/TaskCards", () => ({
  ErrorNotice: (props: unknown) => props,
}));
vi.mock("../../client/src/lib/trpc", () => {
  const mutation = (mutate: unknown) => ({
    useMutation: (options: Record<string, unknown>) => {
      mocks.mutations.push(options);
      return { mutate, isPending: false, error: null, reset: vi.fn() };
    },
  });
  const query = (name: "list" | "thread" | "directory" | "inbox") => ({
    useQuery: (input: unknown) => {
      if (name === "list") mocks.listInput(input);
      if (name === "inbox") mocks.inboxInput(input);
      return { ...mocks[name], refetch: mocks.invalidate };
    },
  });
  return {
    trpc: {
      useUtils: () => ({
        servicing: {
          directory: { setData: mocks.setData },
          requests: { list: { invalidate: mocks.invalidate } },
          notifications: { list: { invalidate: mocks.invalidate } },
        },
      }),
      servicing: {
        directory: query("directory"),
        initializeDirectory: mutation(mocks.initialize),
        saveBeneficiaryDraft: mutation(mocks.save),
        requests: {
          list: query("list"),
          get: query("thread"),
          create: mutation(mocks.create),
          update: mutation(mocks.update),
        },
        notifications: {
          list: query("inbox"),
          markRead: mutation(mocks.markRead),
        },
      },
    },
  };
});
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
function find(tree: ReactNode, predicate: (node: Node) => boolean) {
  const node = elements(tree).find(predicate);
  if (!node)
    throw new Error(`Missing expected element in: ${text(tree).slice(0, 500)}`);
  return node;
}
function button(tree: ReactNode, label: string) {
  return find(
    tree,
    node => node.type === "button" && text(node.props.children) === label
  );
}
function field(tree: ReactNode, label: string) {
  const wrapper = find(
    tree,
    node => node.type === "label" && text(node.props.children).includes(label)
  );
  return find(wrapper.props.children, node =>
    ["input", "textarea", "select"].includes(node.type as string)
  );
}
function mount<T>(component: () => T) {
  const states: unknown[] = [];
  const refs: unknown[] = [];
  let stateIndex = 0;
  let refIndex = 0;
  vi.mocked(useState).mockImplementation(((initial: unknown) => {
    const index = stateIndex++;
    if (!(index in states))
      states[index] = typeof initial === "function" ? initial() : initial;
    return [
      states[index],
      (next: unknown) => {
        states[index] = typeof next === "function" ? next(states[index]) : next;
      },
    ];
  }) as typeof useState);
  vi.mocked(useRef).mockImplementation(((initial: unknown) => {
    const index = refIndex++;
    refs[index] ??= { current: initial };
    return refs[index];
  }) as typeof useRef);
  vi.mocked(useEffect).mockImplementation(() => undefined);
  return () => {
    stateIndex = 0;
    refIndex = 0;
    return component();
  };
}
function leafService(
  view: "payments" | "cards" | "loans" | "savings" | "accounts",
  data = { mode: "sandbox", accounts: SANDBOX_ACCOUNTS } as Bootstrap
) {
  const wrapper = CustomerServices({ view, prefix: "/banking", data });
  const root = (wrapper.type as (props: any) => ReactNode)(wrapper.props);
  const leaf = find(
    root,
    node => typeof node.type === "function" && node.type.name !== "Link"
  );
  return mount(() => (leaf.type as (props: any) => ReactNode)(leaf.props));
}
const submit = (tree: ReactNode) =>
  find(tree, node => node.type === "form").props.onSubmit({
    preventDefault: vi.fn(),
  });
function ownRequest(overrides: Partial<ServiceRequest> = {}): ServiceRequest {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    reference: "SR-SYNTHETIC",
    tenantId: 2,
    customerUserId: 5,
    kind: "support",
    subject: "Synthetic own support",
    description: "Please explain the linked prototype case.",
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
  mocks.search = "";
  mocks.online = true;
  mocks.actor = {
    id: 5,
    name: "Synthetic customer",
    role: "user",
    tenantId: 2,
    isActive: true,
  };
  mocks.scopeReady = true;
  mocks.currentScope = true;
  mocks.commands.clear();
  mocks.mutations.length = 0;
  mocks.thread.data = undefined;
  mocks.list.data.items = [];
  mocks.inbox.data = { items: [], unreadCount: 0 };
  mocks.inbox.fetchStatus = "idle";
});
afterEach(async () => {
  vi.unstubAllGlobals();
  const actual = await vi.importActual<typeof import("react")>("react");
  vi.mocked(useState).mockImplementation(actual.useState);
  vi.mocked(useRef).mockImplementation(actual.useRef);
  vi.mocked(useEffect).mockImplementation(actual.useEffect);
});

describe("customer support explicit internal-record confirmation", () => {
  it("does not create a request on render or review, then confirms only the reviewed support payload", () => {
    mocks.search = "?sampleEntryId=sample-5&recognition=unrecognised";
    const render = mount(() => CustomerSupport({ prefix: "/banking" }));
    let tree = render();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(text(tree)).toContain("sample-5");
    submit(tree);
    tree = render();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(button(tree, "Confirm internal support record").props.disabled).toBe(
      true
    );
    const checkbox = find(
      tree,
      node => node.type === "input" && node.props.type === "checkbox"
    );
    checkbox.props.onChange({ target: { checked: true } });
    tree = render();
    const confirm = button(tree, "Confirm internal support record");
    expect(confirm.props.disabled).toBe(false);
    confirm.props.onClick();
    confirm.props.onClick();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    const first = mocks.create.mock.calls[0][0];
    const second = mocks.create.mock.calls[1][0];
    expect(first).toEqual(second);
    expect(first.kind).toBe("support");
    expect(first.sampleEntryId).toBe("sample-5");
    expect(first).not.toHaveProperty("tenantId");
    expect(first).not.toHaveProperty("action");
    expect(first.idempotencyKey).toMatch(/^[\da-f-]{36}$/);
    expect(
      mocks.mutations.every(
        options => options.networkMode === "always" && options.retry === false
      )
    ).toBe(true);
  });
  it("disables confirmation offline without automatic retry or mutation", () => {
    mocks.online = false;
    mocks.search = "?caseId=00000000-0000-4000-8000-000000000001";
    const render = mount(() => CustomerSupport({ prefix: "/app" }));
    let tree = render();
    submit(tree);
    tree = render();
    find(
      tree,
      node => node.type === "input" && node.props.type === "checkbox"
    ).props.onChange({ target: { checked: true } });
    tree = render();
    expect(button(tree, "Confirm internal support record").props.disabled).toBe(
      true
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(text(tree)).toContain("nothing queues or replays");
  });
  it("cannot review a support secret and never saves it", () => {
    const render = mount(() => CustomerSupport({ prefix: "/app" }));
    let tree = render();
    field(tree, "What would you like help understanding?").props.onChange({
      target: { value: "Please use OTP: 123456 to inspect this." },
    });
    tree = render();
    submit(tree);
    tree = render();
    expect(
      elements(tree).some(
        node =>
          node.type === "button" &&
          text(node.props.children) === "Confirm internal support record"
      )
    ).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("constructs minimal support links without full transaction data", () => {
    const href = supportHref("/app", {
      sampleEntryId: "sample-5",
      recognition: "unrecognised",
    });
    expect(href).toBe(
      "/app/support?sampleEntryId=sample-5&recognition=unrecognised"
    );
    expect(href).not.toContain("820000");
  });
  it("hides a foreign customer's support thread even for a broadly returned fixture", () => {
    mocks.search = "?requestId=00000000-0000-4000-8000-000000000001";
    mocks.thread.data = {
      request: ownRequest({
        customerUserId: 999,
        subject: "Private foreign subject",
      }),
      events: [],
    };
    const tree = mount(() => CustomerSupport({ prefix: "/app" }))();
    expect(text(tree)).not.toContain("Private foreign subject");
    expect(
      elements(tree).some(node =>
        node.props.message?.includes("unavailable for this customer")
      )
    ).toBe(true);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("requires review before an own-support reply and preserves version and retry key", () => {
    mocks.search = "?requestId=00000000-0000-4000-8000-000000000001";
    mocks.thread.data = { request: ownRequest(), events: [] };
    const render = mount(() => CustomerSupport({ prefix: "/app" }));
    let tree = render();
    field(tree, "Reply without secrets").props.onChange({
      target: { value: "Please explain the sample case status." },
    });
    tree = render();
    submit(tree);
    tree = render();
    expect(mocks.update).not.toHaveBeenCalled();
    button(tree, "Confirm internal reply").props.onClick();
    button(tree, "Confirm internal reply").props.onClick();
    expect(mocks.update.mock.calls[0][0]).toMatchObject({
      id: ownRequest().id,
      action: "reply",
      expectedVersion: 3,
      message: "Please explain the sample case status.",
    });
    expect(mocks.update.mock.calls[0][0]).toEqual(
      mocks.update.mock.calls[1][0]
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("does not offer replies on a closed support record", () => {
    mocks.search = "?requestId=00000000-0000-4000-8000-000000000001";
    mocks.thread.data = {
      request: ownRequest({ status: "closed" }),
      events: [],
    };
    const tree = mount(() => CustomerSupport({ prefix: "/app" }))();
    expect(text(tree)).toContain("This internal thread is closed");
    expect(elements(tree).some(node => node.type === "textarea")).toBe(false);
  });
});
describe("customer service authority boundaries", () => {
  it("initializes the directory only through the explicit button", () => {
    const render = leafService("accounts");
    const tree = render();
    expect(mocks.initialize).not.toHaveBeenCalled();
    button(tree, "Initialize my synthetic directory").props.onClick();
    expect(mocks.initialize).toHaveBeenCalledTimes(1);
    expect(text(tree)).toContain("does not open a bank account");
  });
  it("disables directory initialization offline", () => {
    mocks.online = false;
    const tree = leafService("accounts")();
    expect(
      button(tree, "Initialize my synthetic directory").props.disabled
    ).toBe(true);
    expect(mocks.initialize).not.toHaveBeenCalled();
  });
  it("reviews a bill then ends at unavailable bank handoff with no tRPC mutation", () => {
    const render = leafService("payments");
    let tree = render();
    field(tree, "Synthetic customer reference").props.onChange({
      target: { value: "ELEC-0012" },
    });
    tree = render();
    submit(tree);
    tree = render();
    expect(text(tree)).toContain("Bill review — no authorisation");
    expect(text(tree)).toContain(
      "Disconnected. No bill-payment or transfer command is available."
    );
    button(tree, "Check bank handoff availability").props.onClick();
    tree = render();
    const ending = find(
      tree,
      node =>
        typeof node.type === "function" &&
        node.type.name === "UnavailableEnding"
    );
    expect(ending.props.title).toBe("Bank bill-payment unavailable");
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("does not progress an invalid bill reference", () => {
    const render = leafService("payments");
    let tree = render();
    field(tree, "Synthetic customer reference").props.onChange({
      target: { value: "UNVERIFIED" },
    });
    tree = render();
    submit(tree);
    tree = render();
    expect(text(tree)).not.toContain("Bill review — no authorisation");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("card review cannot change a card status or submit a bank command", () => {
    const render = leafService("cards");
    let tree = render();
    button(tree, "Review card request").props.onClick();
    tree = render();
    expect(text(tree)).toContain("No card state changes.");
    button(tree, "Check issuer handoff availability").props.onClick();
    tree = render();
    expect(
      find(
        tree,
        node =>
          typeof node.type === "function" &&
          node.type.name === "UnavailableEnding"
      ).props.title
    ).toBe("Bank card servicing unavailable");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("loan assumptions show arithmetic, adviser review remains unsent", () => {
    const render = leafService("loans");
    let tree = render();
    submit(tree);
    tree = render();
    expect(text(tree)).toContain(
      "A positive result does not establish affordability."
    );
    button(tree, "Review an adviser request").props.onClick();
    tree = render();
    expect(text(tree)).toContain(
      "No application, credit approval or decline is submitted."
    );
    button(tree, "Check adviser handoff availability").props.onClick();
    tree = render();
    expect(
      find(
        tree,
        node =>
          typeof node.type === "function" &&
          node.type.name === "UnavailableEnding"
      ).props.title
    ).toBe("Bank lending-adviser intake unavailable");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("sample recognition is session-only and does not submit a support record", () => {
    const render = mount(() =>
      CustomerTransactionDetails({ row: SANDBOX_ACTIVITY[4], prefix: "/app" })
    );
    let tree = render();
    button(tree, "I recognise this").props.onClick();
    tree = render();
    expect(text(tree)).toContain("No bank flag is cleared");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("empty inbox is an honest loaded empty state, not a fabricated notification", () => {
    const tree = mount(() => CustomerInbox({ prefix: "/app" }))();
    expect(text(tree)).toContain("No internal notifications");
    expect(text(tree)).toMatch(/0\s+unread/);
    expect(mocks.markRead).not.toHaveBeenCalled();
  });
  it("a cold paused inbox is unavailable rather than empty or zero unread", () => {
    mocks.inbox.fetchStatus = "paused";
    const tree = mount(() => CustomerInbox({ prefix: "/app" }))();
    expect(text(tree)).toContain("unavailable, not empty");
    expect(text(tree)).not.toContain("No internal notifications");
    expect(text(tree)).not.toMatch(/0\s+unread/);
  });
  it("offline inbox does not queue mark-read while preserving related support navigation", () => {
    mocks.online = false;
    mocks.inbox.data = {
      items: [
        {
          id: "notice-1",
          title: "Internal request updated",
          body: "Internal prototype only",
          requestId: ownRequest().id,
          readAt: null,
          createdAt: 1,
        },
      ],
      unreadCount: 1,
    };
    const tree = mount(() => CustomerInbox({ prefix: "/app" }))();
    expect(button(tree, "Mark read").props.disabled).toBe(true);
    expect(mocks.markRead).not.toHaveBeenCalled();
    expect(
      elements(tree).some(
        node => node.props.href === `/app/support?requestId=${ownRequest().id}`
      )
    ).toBe(true);
  });
});
describe("non-submitting customer shortcut and focus", () => {
  it("only launches on Ctrl/Meta K, never on repeat and removes the handler", () => {
    const add = vi.fn();
    const remove = vi.fn();
    const launch = vi.fn();
    vi.stubGlobal("window", {
      addEventListener: add,
      removeEventListener: remove,
    });
    let cleanup: void | (() => void);
    vi.mocked(useEffect).mockImplementation(effect => {
      cleanup = effect();
    });
    useAskShortcut(true, launch);
    const handler = add.mock.calls[0][1];
    const preventDefault = vi.fn();
    handler({
      ctrlKey: true,
      metaKey: false,
      key: "k",
      repeat: false,
      preventDefault,
    });
    handler({
      ctrlKey: false,
      metaKey: true,
      key: "K",
      repeat: false,
      preventDefault,
    });
    handler({ ctrlKey: true, key: "k", repeat: true, preventDefault });
    handler({
      ctrlKey: false,
      metaKey: false,
      key: "k",
      repeat: false,
      preventDefault,
    });
    expect(launch).toHaveBeenCalledTimes(2);
    expect(preventDefault).toHaveBeenCalledTimes(2);
    cleanup!();
    expect(remove).toHaveBeenCalledWith("keydown", handler);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("does not register a launcher when the workspace is closed", () => {
    const add = vi.fn();
    vi.stubGlobal("window", { addEventListener: add });
    vi.mocked(useEffect).mockImplementation(effect => {
      effect();
    });
    useAskShortcut(false, vi.fn());
    expect(add).not.toHaveBeenCalled();
  });
  it("sets a route title without stealing signing-review focus", () => {
    const focus = vi.fn();
    const querySelector = vi.fn(() => ({ focus }));
    vi.stubGlobal("document", { title: "", querySelector });
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    const render = mount(() =>
      useCustomerNavigation(
        "/app/review/00000000-0000-4000-8000-000000000001",
        true
      )
    );
    vi.mocked(useEffect).mockImplementation(effect => {
      effect();
    });
    render();
    expect(document.title).toContain(
      "Transfer review | SmartBank AI mobile-web preview"
    );
    expect(querySelector).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });
});

describe("customer auth scope and unresolved reply regressions", () => {
  it("withholds a same-user old-tenant thread, events, and list item", () => {
    mocks.search = "?requestId=00000000-0000-4000-8000-000000000001";
    mocks.actor.tenantId = 8;
    mocks.thread.data = {
      request: ownRequest({ subject: "Old tenant private subject" }),
      events: [],
    };
    let tree = mount(() => CustomerSupport({ prefix: "/app" }))();
    expect(text(tree)).not.toContain("Old tenant private subject");
    expect(elements(tree).some(node => node.type === "textarea")).toBe(false);
    mocks.search = "";
    mocks.list.data.items = [
      ownRequest({ subject: "Old tenant private subject" }),
    ];
    tree = mount(() => CustomerSupport({ prefix: "/app" }))();
    expect(text(tree)).not.toContain("Old tenant private subject");
  });
  it("gates sensitive snapshots before scope cleanup effects and changes the local subtree key", () => {
    mocks.list.data.items = [ownRequest({ subject: "Old scoped record" })];
    mocks.scopeReady = false;
    expect(
      text(mount(() => CustomerSupport({ prefix: "/app" }))())
    ).not.toContain("Old scoped record");
    mocks.inbox.data = {
      items: [
        {
          id: "notice",
          title: "Old inbox secret",
          body: "Private",
          requestId: null,
          readAt: null,
          createdAt: 1,
        },
      ],
      unreadCount: 1,
    };
    expect(
      text(mount(() => CustomerInbox({ prefix: "/app" }))())
    ).not.toContain("Old inbox secret");
    const root = CustomerServices({ view: "accounts", prefix: "/app" });
    expect(text(root)).toContain("Loading your authenticated services scope");
    mocks.scopeReady = true;
    const first = CustomerServices({ view: "beneficiaries", prefix: "/app" });
    mocks.actor.tenantId = 8;
    const second = CustomerServices({ view: "beneficiaries", prefix: "/app" });
    expect(first.key).not.toBe(second.key);
  });
  it("replays the immutable original reply after a lost response and a version/status refetch", () => {
    mocks.search = "?requestId=00000000-0000-4000-8000-000000000001";
    mocks.thread.data = { request: ownRequest(), events: [] };
    const render = mount(() => CustomerSupport({ prefix: "/app" }));
    let tree = render();
    field(tree, "Reply without secrets").props.onChange({
      target: { value: "Please explain the sample status." },
    });
    tree = render();
    submit(tree);
    tree = render();
    button(tree, "Confirm internal reply").props.onClick();
    const original = mocks.update.mock.calls[0][0];
    mocks.thread.data = {
      request: ownRequest({ version: 4, status: "closed" }),
      events: [],
    };
    tree = render();
    expect(field(tree, "Reply without secrets").props.disabled).toBe(true);
    expect(button(tree, "Edit reply").props.disabled).toBe(true);
    button(tree, "Confirm internal reply").props.onClick();
    expect(mocks.update.mock.calls[1][0]).toEqual(original);
    expect(original.expectedVersion).toBe(3);
    expect(Object.isFrozen(original)).toBe(true);
    expect(text(tree)).toContain("may already be saved");
    button(tree, "Discard unresolved reply / review anew").props.onClick();
    expect(text(render())).toContain("This internal thread is closed");
  });
  it("restores the unresolved original reply after leaving and reopening the same thread", () => {
    mocks.search = "?requestId=00000000-0000-4000-8000-000000000001";
    mocks.thread.data = { request: ownRequest(), events: [] };
    const render = mount(() => CustomerSupport({ prefix: "/app" }));
    field(render(), "Reply without secrets").props.onChange({
      target: { value: "Please explain the reopened sample." },
    });
    submit(render());
    button(render(), "Confirm internal reply").props.onClick();
    const original = mocks.update.mock.calls[0][0];
    mocks.thread.data = { request: ownRequest({ version: 4 }), events: [] };
    const reopened = mount(() => CustomerSupport({ prefix: "/app" }));
    button(reopened(), "Confirm internal reply").props.onClick();
    expect(mocks.update.mock.calls[1][0]).toEqual(original);
    button(
      reopened(),
      "Discard unresolved reply / review anew"
    ).props.onClick();
    expect(mocks.commands.size).toBe(0);
  });
  it("suppresses old-actor success callbacks and late directory cache writes", () => {
    mocks.search = "?sampleEntryId=sample-5&recognition=unrecognised";
    const render = mount(() => CustomerSupport({ prefix: "/app" }));
    let tree = render();
    submit(tree);
    tree = render();
    find(
      tree,
      node => node.type === "input" && node.props.type === "checkbox"
    ).props.onChange({ target: { checked: true } });
    button(render(), "Confirm internal support record").props.onClick();
    mocks.currentScope = false;
    mocks.create.mock.calls[0][1].onSuccess({
      id: ownRequest().id,
      reference: "Old actor reference",
    });
    expect(text(render())).not.toContain("Old actor reference");
    expect(mocks.invalidate).not.toHaveBeenCalled();
    leafService("accounts")();
    for (const options of mocks.mutations.slice(-2))
      (options.onSuccess as (data: unknown) => void)({ initialized: true });
    expect(mocks.setData).not.toHaveBeenCalled();
  });
  it("uses customer notification audience on list, mark-read, and support invalidation", () => {
    mocks.inbox.data = {
      items: [
        {
          id: "notice",
          title: "Own notice",
          body: "Internal",
          requestId: null,
          readAt: null,
          createdAt: 1,
        },
      ],
      unreadCount: 1,
    };
    const tree = mount(() => CustomerInbox({ prefix: "/app" }))();
    expect(mocks.inboxInput).toHaveBeenCalledWith({ audience: "customer" });
    button(tree, "Mark read").props.onClick();
    expect(mocks.markRead).toHaveBeenCalledWith({
      id: "notice",
      audience: "customer",
    });
    mocks.search = "?sampleEntryId=sample-5&recognition=unrecognised";
    const render = mount(() => CustomerSupport({ prefix: "/app" }));
    submit(render());
    find(
      render(),
      node => node.type === "input" && node.props.type === "checkbox"
    ).props.onChange({ target: { checked: true } });
    button(render(), "Confirm internal support record").props.onClick();
    mocks.create.mock.calls[0][1].onSuccess({
      id: ownRequest().id,
      reference: "Saved",
    });
    expect(mocks.invalidate).toHaveBeenCalledWith({ audience: "customer" });
  });
});
