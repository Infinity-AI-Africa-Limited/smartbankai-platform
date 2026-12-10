import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
  scope: {
    status: "ready",
    tenantId: 7,
    isOwner: false,
    canManage: true,
    user: { id: 10 },
  },
  search: "tab=support",
  data: {} as Record<string, unknown>,
  errors: {} as Record<string, unknown>,
  calls: [] as Array<{ name: string; input: unknown; options: unknown }>,
  scopeReady: true,
  commands: new Map<string, unknown>(),
}));

vi.mock("@/hooks/useTenantScope", () => ({
  useTenantScope: () => ({
    ...testState.scope,
    href: (path: string) =>
      `${path}${path.includes("?") ? "&" : "?"}tenantId=${testState.scope.tenantId}`,
  }),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { ...testState.scope.user, tenantId: testState.scope.tenantId, role: testState.scope.isOwner ? "platform_owner" : "tenant_admin", isActive: true },
    scopeReady: testState.scopeReady,
    scopeKey: `synthetic:${testState.scope.tenantId}`,
    scopeCommands: testState.commands,
    isCurrentScope: () => true,
  }),
}));
vi.mock("wouter", () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.PropsWithChildren<{ href: string }>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useSearchParams: () => [new URLSearchParams(testState.search), vi.fn()],
  useLocation: () => ["/tenant/workspace", vi.fn()],
  useRoute: () => [true, { id: "1" }],
}));
vi.mock("@/lib/trpc", () => {
  const procedure = (path: string) =>
    new Proxy(() => {}, {
      get(_target, key) {
        if (key === "useQuery")
          return (input: unknown, options: unknown) => {
            testState.calls.push({ name: path, input, options });
            return {
              data: testState.data[path],
              error: testState.errors[path],
              isLoading: false,
              isFetching: false,
              refetch: vi.fn(),
            };
          };
        if (key === "useMutation")
          return () => ({ isPending: false, mutateAsync: vi.fn() });
        if (key === "invalidate") return vi.fn();
        return procedure(path ? `${path}.${String(key)}` : String(key));
      },
    });
  const root = procedure("");
  return {
    trpc: new Proxy(root, {
      get(_target, key) {
        return key === "useUtils" ? () => root : procedure(String(key));
      },
    }),
  };
});

import OperationsWorkspace from "@/pages/tenant/OperationsWorkspace";
import {
  AMLView,
  CreditView,
  CustomerDetailView,
  SourcesView,
  TransactionsView,
} from "./LegacyViews";

const requestId = "00000000-0000-4000-8000-000000000001";
const row = {
  id: requestId,
  reference: "SR-INTERNAL-1",
  tenantId: 7,
  customerUserId: 15,
  kind: "support",
  subject: "Customer support request",
  description: "Masked customer support question",
  status: "open",
  assignedToUserId: null,
  version: 2,
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

beforeEach(() => {
  testState.scope = {
    status: "ready",
    tenantId: 7,
    isOwner: false,
    canManage: true,
    user: { id: 10 },
  };
  testState.search = "tab=support";
  testState.data = {};
  testState.errors = {};
  testState.calls = [];
  testState.scopeReady = true;
  testState.commands = new Map();
});

describe("operations workspace rendered contract", () => {
  it("does not mount old servicing snapshots before auth-scope cleanup", () => {
    testState.scopeReady = false;
    testState.data["servicing.requests.list"] = { items: [row], total: 1 };
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).not.toContain(row.subject);
    expect(testState.calls.some(call => call.name.startsWith("servicing."))).toBe(false);
  });
  it("does not mount servicing queries before explicit owner selection", () => {
    testState.scope.status = "selection_required";
    testState.scope.isOwner = true;
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("Choose a tenant to continue");
    expect(
      testState.calls.some(call => call.name.startsWith("servicing."))
    ).toBe(false);
  });
  it("keeps selected-row descriptive context in the create-review form", () => {
    testState.search = "tab=review&reviewKind=aml_review&rowRef=aml-alert-23";
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("aml-alert-23");
    expect(html).toContain("Selected legacy reference");
    expect(html).toContain("Internal aml review: aml-alert-23");
    expect(
      testState.calls.find(call => call.name === "servicing.requests.list")
        ?.input
    ).toMatchObject({ tenantId: 7, kind: "aml_review" });
  });
  it("shows real support create/queue controls with explicit selected tenant input", () => {
    testState.data["servicing.requests.list"] = {
      items: [row],
      total: 1,
      offset: 0,
      limit: 20,
    };
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("Create internal request");
    expect(html).toContain("SR-INTERNAL-1");
    expect(html).toContain("Only this page is shown");
    expect(
      testState.calls.find(call => call.name === "servicing.requests.list")
        ?.input
    ).toEqual({
      tenantId: 7,
      kind: "support",
      status: undefined,
      limit: 20,
      offset: 0,
    });
  });
  it("renders a persisted customer reply thread and internal-only manager transitions", () => {
    testState.search = `tab=support&requestId=${requestId}`;
    testState.data["servicing.requests.get"] = {
      request: row,
      events: [
        {
          id: "event",
          action: "reply",
          actorUserId: 15,
          message: "Persisted customer follow-up",
          createdAt: 1700000000000,
        },
      ],
    };
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("Persisted customer follow-up");
    expect(html).toContain("Send reply");
    expect(html).toContain("Mark internally reviewed");
    expect(html).not.toContain("Close internal request");
    expect(html).not.toContain("Approve loan");
  });
  it("withholds mismatched tenant request details and all updates", () => {
    testState.search = `tab=support&requestId=${requestId}`;
    testState.data["servicing.requests.get"] = {
      request: {
        ...row,
        tenantId: 8,
        subject: "Do not render other tenant content",
      },
      events: [],
    };
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("does not match the selected tenant");
    expect(html).not.toContain("Do not render other tenant content");
    expect(html).not.toContain("Send reply");
  });
  it("does not turn a failed queue read into an empty successful queue", () => {
    testState.errors["servicing.requests.list"] = new Error(
      "private connection details must not render"
    );
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("Records unavailable");
    expect(html).toContain("Retry read");
    expect(html).not.toContain("private connection details");
    expect(html).not.toContain("No records in this loaded");
  });
  it("distinguishes unsaved defaults and withholds analyst settings mutation controls", () => {
    testState.search = "tab=settings";
    testState.scope.canManage = false;
    testState.data["servicing.settings.get"] = {
      version: 0,
      reviewThreshold: 50,
      escalationThreshold: 80,
      inAppEnabled: true,
      updatedAt: 0,
      source: "sql_prototype",
    };
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("Unsaved server defaults");
    expect(html).toContain('<fieldset disabled=""');
    expect(html).toContain("Analysts have read-only settings access");
    expect(html).not.toContain("Settings saved successfully");
  });
  it("makes actual report downloads available only for an existing loaded artifact", () => {
    testState.search = `tab=reports&requestId=${requestId}`;
    testState.data["servicing.requests.get"] = {
      request: {
        ...row,
        kind: "report",
        artifact: {
          title: "Internal snapshot",
          source: "sql_prototype",
          scopeTenantId: 7,
          asOf: 1700000000000,
          rows: [],
          coverage: "Latest 0 of 0",
          disclaimer: "Not a filing",
          digest: "abc",
        },
      },
      events: [],
    };
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("Download actual report JSON");
    expect(html).toContain("Download actual report CSV");
    expect(html).toContain("Latest 0 of 0");
    expect(html).toContain("Not a filing");
    testState.data["servicing.requests.get"] = { request: row, events: [] };
    expect(renderToStaticMarkup(<OperationsWorkspace />)).not.toContain(
      "Download actual report"
    );
  });
  it("presents recipient inbox unread counts honestly and a working mark-read action", () => {
    testState.search = "tab=inbox";
    testState.data["servicing.notifications.list"] = {
      unreadCount: 110,
      items: [
        {
          id: "notice",
          title: "Own notification",
          body: "Persisted notice",
          requestId,
          readAt: null,
          createdAt: 1700000000000,
        },
      ],
    };
    const html = renderToStaticMarkup(<OperationsWorkspace />);
    expect(html).toContain("110 unread across your own recipient scope");
    expect(html).toContain("Mark read");
    expect(html).toContain(`requestId=${requestId}`);
  });
});

describe("legacy views truthful selected-row mapping", () => {
  it("fraud review link encodes the selected transaction row, never just the first record", () => {
    testState.data["tenantCustomers.transactions"] = [
      {
        id: 17,
        transactionRef: "TX-SELECTED-17",
        amount: "125.00",
        currency: "NGN",
        channel: "web_banking",
        status: "success",
        fraudStatus: "flagged",
        riskScore: "45.00",
        createdAt: 1700000000000,
      },
    ];
    const html = renderToStaticMarkup(<TransactionsView fraudOnly />);
    expect(html).toContain("TX-SELECTED-17");
    expect(html).toContain("reviewKind=fraud_review");
    expect(html).toContain("rowRef=transaction-17");
    expect(html).toContain("tenantId=7");
  });
  it("AML and credit links retain the selected source record references", () => {
    testState.data["compliance.amlAlerts"] = [
      {
        id: 23,
        alertType: "Synthetic typology",
        severity: "high",
        status: "open",
        createdAt: 1700000000000,
      },
    ];
    expect(renderToStaticMarkup(<AMLView />)).toContain("rowRef=aml-alert-23");
    testState.data["credit.applications"] = [
      {
        id: 31,
        applicationRef: "APP-31",
        requestedAmount: "150000.00",
        creditScore: 610,
        status: "pending",
      },
    ];
    const credit = renderToStaticMarkup(<CreditView />);
    expect(credit).toContain("rowRef=credit-application-31");
    expect(credit).toContain("APP-31");
    expect(credit).not.toContain("Compute score");
  });
  it("maps real customer fields and masks identifiers without invented attributes", () => {
    testState.data["tenantCustomers.byId"] = {
      id: 1,
      tenantId: 7,
      customerId: "CUS-1",
      firstName: "A…",
      lastName: "B…",
      accountNumber: "0123456789",
      accountType: "savings",
      segment: "sme",
      kycLevel: "tier1",
      riskRating: "medium",
      creditScore: 600,
      isActive: true,
      preferredChannel: "mobile",
      state: "Lagos",
      createdAt: 1700000000000,
    };
    const html = renderToStaticMarkup(<CustomerDetailView />);
    expect(html).toContain("CUS-1");
    expect(html).toContain("••••6789");
    expect(html).not.toContain("0123456789");
    expect(html).not.toContain("Churn Probability");
    expect(
      testState.calls.find(call => call.name === "tenantCustomers.byId")?.input
    ).toEqual({ id: 1, tenantId: 7 });
  });
  it("does not repeat stored connection labels as live attestations or offer fake sync", () => {
    testState.data["tenantDataSources.list"] = [
      {
        id: 1,
        name: "Synthetic source",
        type: "core_banking",
        provider: "Sample",
        status: "connected",
        recordsIngested: 12,
        lastSyncAt: null,
      },
    ];
    const html = renderToStaticMarkup(<SourcesView />);
    expect(html).toContain("Adapter disconnected");
    expect(html).toContain("Refresh stored inventory");
    expect(html).not.toContain("Sync all");
    expect(html).not.toContain("Sync initiated");
  });
});
