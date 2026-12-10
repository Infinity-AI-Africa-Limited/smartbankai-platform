import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import type { User } from "../drizzle/schema";
import {
  assertMembershipChange,
  isOwnerRole,
  requireActive,
  requireOwner,
  resolveStaffTenant,
} from "./access";
import * as dto from "../shared/operations-dto";

vi.mock("./db", async importOriginal => {
  const original = await importOriginal<typeof import("./db")>();
  return {
    ...original,
    getTenantById: vi.fn(async (id: number) => ({
      id,
      status: "active",
      name: "Synthetic tenant",
      updatedAt: new Date(0),
    })),
    getCustomers: vi.fn(async () => []),
    getCustomerById: vi.fn(async () => undefined),
    getTransactions: vi.fn(async () => []),
    getFlaggedTransactions: vi.fn(async () => []),
    getFraudStats: vi.fn(async () => ({ totalRecords: 0 })),
    getCreditApplications: vi.fn(async () => []),
    getComplianceReports: vi.fn(async () => []),
    getAmlAlerts: vi.fn(async () => []),
    getAuditLogs: vi.fn(async () => []),
    getAiDecisions: vi.fn(async () => []),
    getLatestAgentMetrics: vi.fn(async () => []),
    getChannelSessions: vi.fn(async () => []),
    getChannelStats: vi.fn(async () => ({})),
    getAgentEvents: vi.fn(async () => []),
    getAgentEventStats: vi.fn(async () => []),
    getDataSources: vi.fn(async () => []),
    getDataSourceById: vi.fn(async () => undefined),
    getTenantAgents: vi.fn(async () => []),
    getTenantTransactionStats: vi.fn(async () => ({})),
    getCustomerStats: vi.fn(async () => ({})),
    createTenant: vi.fn(),
    updateTenant: vi.fn(),
    updateUserMembership: vi.fn(),
    clearChatHistory: vi.fn(),
  };
});
import * as db from "./db";
import { appRouter } from "./routers";

const at = new Date(0);
function actor(
  role: User["role"] = "platform_owner",
  patch: Partial<User> = {}
): User {
  return {
    id: 1,
    openId: "synthetic",
    name: "Synthetic",
    email: "synthetic@example.invalid",
    loginMethod: "test",
    role,
    tenantId: 4,
    isActive: true,
    createdAt: at,
    updatedAt: at,
    lastSignedIn: at,
    ...patch,
  };
}
function caller(user: User | null) {
  return appRouter.createCaller({
    user,
    req: { protocol: "https", headers: {} },
    res: { clearCookie: vi.fn() },
  } as unknown as TrpcContext);
}
const txPayload = {
  transaction_id: "synthetic",
  amount_ngn: 100,
  channel: "mobile",
  hour_of_day: 10,
  day_of_week: 1,
};
const routes: Array<[string, unknown?]> = [
  ["platform.stats"],
  ["platform.agentMetrics"],
  ["tenants.list"],
  ["tenants.stats"],
  ["tenants.byId", { id: 4 }],
  ["tenants.create", { name: "Synthetic bank", slug: "synthetic-bank" }],
  [
    "tenants.update",
    { id: 4, data: { name: "Synthetic renamed" }, reason: "Synthetic reason" },
  ],
  ["agents.forTenant", { tenantId: 4 }],
  [
    "agents.toggle",
    { tenantId: 4, agentName: "Conversational", isEnabled: true },
  ],
  [
    "agents.updateConfig",
    { tenantId: 4, agentName: "Conversational", config: {} },
  ],
  ["agents.allMetrics"],
  ["aiAdvisory.health"],
  ["aiAdvisory.fraud", { tenantId: 4, payload: txPayload }],
  [
    "aiAdvisory.credit",
    {
      tenantId: 4,
      payload: {
        customer_id: "synthetic",
        monthly_income_ngn: 100,
        employment_type: "salaried",
        loan_amount_ngn: 100,
        loan_tenure_months: 12,
        existing_monthly_obligations_ngn: 0,
        repayment_history_score: 50,
        bvn_verified: false,
        account_age_months: 12,
        avg_monthly_balance_ngn: 100,
      },
    },
  ],
  ["aiAdvisory.aml", { tenantId: 4, payload: txPayload }],
  [
    "aiAdvisory.recommendation",
    {
      tenantId: 4,
      payload: {
        customer_id: "synthetic",
        products_held: [],
        channel_preference: "mobile",
        account_age_months: 12,
      },
    },
  ],
  [
    "aiAdvisory.assistant",
    {
      tenantId: 4,
      payload: { session_id: "synthetic", message: "Synthetic question" },
    },
  ],
  ["aiAdvisory.decisions", {}],
  ["fraud.transactions", {}],
  ["fraud.flagged", {}],
  ["fraud.stats"],
  ["fraud.assess", { tenantId: 4, payload: txPayload }],
  ["credit.applications", {}],
  ["credit.score", {}],
  ["compliance.reports", {}],
  ["compliance.amlAlerts", {}],
  ["compliance.analyseTransaction", { tenantId: 4, payload: txPayload }],
  ["compliance.auditLogs", {}],
  ["compliance.generateReport", {}],
  ["billing.records", {}],
  ["billing.summary"],
  ["billing.invoices", {}],
  ["users.list"],
  ["users.updateMembership", {}],
  ["users.updateRole", {}],
  ["chat.history"],
  ["chat.send", { message: "Synthetic" }],
  ["chat.clear"],
  ["tenantCustomers.list", { tenantId: 4 }],
  ["tenantCustomers.byId", { id: 8 }],
  ["tenantCustomers.stats", { tenantId: 4 }],
  ["tenantCustomers.transactions", { tenantId: 4 }],
  ["tenantChannels.sessions", { tenantId: 4 }],
  ["tenantChannels.stats", { tenantId: 4 }],
  ["tenantAgentEvents.list", { tenantId: 4 }],
  ["tenantAgentEvents.stats", { tenantId: 4 }],
  ["tenantDataSources.list", { tenantId: 4 }],
  ["tenantDataSources.sync", { tenantId: 4, sourceId: 9 }],
  ["tenantOverview.summary", { tenantId: 4 }],
  ["tenantOverview.agentNetwork", { tenantId: 4 }],
  ["tenantOverview.recentActivity", { tenantId: 4 }],
  ["tenantDeployment.status", { tenantId: 4 }],
  ["tenantDeployment.connectivity", { tenantId: 4 }],
];
async function invoke(
  c: ReturnType<typeof caller>,
  path: string,
  input: unknown
) {
  const [group, procedure] = path.split(".");
  return (c as any)[group][procedure](input);
}
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("shared active role and tenant boundary", () => {
  it("recognizes only the owner and legacy admin owner alias", () => {
    expect(isOwnerRole("platform_owner")).toBe(true);
    expect(isOwnerRole("admin")).toBe(true);
    for (const role of ["tenant_admin", "analyst", "user", "unknown"])
      expect(isOwnerRole(role)).toBe(false);
  });
  it("fails closed for missing or inactive status", () => {
    expect(() => requireActive(null)).toThrow();
    expect(() => requireActive(actor("user", { isActive: false }))).toThrow();
    expect(() =>
      requireActive(
        actor("user", { isActive: undefined as unknown as boolean })
      )
    ).toThrow();
    expect(() => requireOwner(actor("tenant_admin"))).toThrow();
  });
  it("derives staff scope and grants global scope only to owners", () => {
    expect(resolveStaffTenant(actor())).toBeUndefined();
    expect(resolveStaffTenant(actor("admin"), 5)).toBe(5);
    for (const role of ["tenant_admin", "analyst"] as const) {
      expect(resolveStaffTenant(actor(role))).toBe(4);
      expect(resolveStaffTenant(actor(role), 4)).toBe(4);
      expect(() => resolveStaffTenant(actor(role), 5)).toThrow();
      expect(() =>
        resolveStaffTenant(actor(role, { tenantId: null }))
      ).toThrow();
    }
    for (const id of [0, -1, 1.5, NaN, Infinity])
      expect(() => resolveStaffTenant(actor(), id)).toThrow();
    expect(() => resolveStaffTenant(actor("user"), 4)).toThrow();
  });
  it("protects self lockout and last active owner even for legacy owner aliases", () => {
    const owner = actor("platform_owner", { tenantId: null });
    expect(() =>
      assertMembershipChange(
        owner,
        owner,
        { role: "user", isActive: true, tenantId: null },
        2
      )
    ).toThrow();
    expect(() =>
      assertMembershipChange(
        owner,
        owner,
        { role: "platform_owner", isActive: false, tenantId: null },
        2
      )
    ).toThrow();
    expect(() =>
      assertMembershipChange(
        owner,
        actor("admin", { id: 2, tenantId: null }),
        { role: "user", isActive: false, tenantId: null },
        1
      )
    ).toThrow();
    expect(() =>
      assertMembershipChange(
        owner,
        actor("admin", { id: 2, tenantId: null }),
        { role: "user", isActive: true, tenantId: null },
        2
      )
    ).not.toThrow();
    expect(() =>
      assertMembershipChange(
        owner,
        actor("user", { id: 2 }),
        { role: "analyst", isActive: true, tenantId: null },
        2
      )
    ).toThrow();
  });
});

describe.each(routes)("legacy procedure %s", (path, input) => {
  it("denies ordinary customers before reading staff data", async () => {
    await expect(
      invoke(caller(actor("user")), path, input)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.getTenantById).not.toHaveBeenCalled();
  });
  it("denies inactive owners", async () => {
    await expect(
      invoke(caller(actor("platform_owner", { isActive: false })), path, input)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.getTenantById).not.toHaveBeenCalled();
  });
  it("denies anonymous actors", async () => {
    await expect(invoke(caller(null), path, input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});

describe("tenant/resource binding and strict administration contracts", () => {
  it("rejects cross-tenant staff on every tenant read family", async () => {
    const staff = caller(actor("tenant_admin"));
    for (const [path, input] of routes.filter(
      ([, v]) => v && typeof v === "object" && "tenantId" in v
    )) {
      const value = { ...(input as object), tenantId: 5 };
      await expect(invoke(staff, path, value)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    expect(db.getTenantById).not.toHaveBeenCalled();
  });
  it("enforces tenant status and derives own tenant on optional-scope reads", async () => {
    await caller(actor("analyst")).fraud.transactions({});
    expect(db.getTransactions).toHaveBeenCalledWith(4, 30);
    vi.mocked(db.getTenantById).mockResolvedValueOnce({
      id: 4,
      status: "suspended",
    } as any);
    await expect(
      caller(actor("analyst")).fraud.transactions({})
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.getTransactions).toHaveBeenCalledTimes(1);
  });
  it("binds customer lookup to scope and refuses foreign customer transaction filters", async () => {
    const staff = caller(actor("analyst"));
    await expect(staff.tenantCustomers.byId({ id: 8 })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(db.getCustomerById).toHaveBeenCalledWith(8, 4);
    await expect(
      staff.tenantCustomers.transactions({ tenantId: 4, customerId: 8 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.getTransactions).not.toHaveBeenCalled();
  });
  it("applies customer filters instead of ignoring them", async () => {
    vi.mocked(db.getCustomerById).mockResolvedValueOnce({
      id: 8,
      tenantId: 4,
    } as any);
    await caller(actor("analyst")).tenantCustomers.transactions({
      tenantId: 4,
      customerId: 8,
      limit: 12,
    });
    expect(db.getTransactions).toHaveBeenCalledWith(4, 12, 8);
  });
  it("binds connector IDs and never reports a fabricated sync success", async () => {
    const staff = caller(actor("tenant_admin"));
    await expect(
      staff.tenantDataSources.sync({ tenantId: 4, sourceId: 99 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.getDataSourceById).toHaveBeenCalledWith(99, 4);
    vi.mocked(db.getDataSourceById).mockResolvedValueOnce({
      id: 99,
      tenantId: 4,
    } as any);
    await expect(
      staff.tenantDataSources.sync({ tenantId: 4, sourceId: 99 })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it("rejects arbitrary tenant fields, missing reasons, extra membership flags and out-of-range pages", async () => {
    const c = caller(actor());
    const inputs = [
      c.tenants.update({
        id: 4,
        data: { apiBaseUrl: "https://unsafe.invalid" },
        reason: "Synthetic reason",
      } as any),
      c.tenants.update({ id: 4, data: { status: "active" } } as any),
      c.tenants.update({ id: 4, data: {}, reason: "Synthetic reason" }),
      c.users.updateMembership({
        userId: 2,
        role: "user",
        tenantId: 4,
        isActive: true,
        reason: "Synthetic reason",
        openId: "unsafe",
      } as any),
      c.users.updateRole({ userId: 2, role: "user" } as any),
      c.compliance.auditLogs({ limit: 101 }),
      c.compliance.auditLogs({ offset: -1 }),
      c.fraud.transactions({ limit: 1.5 }),
      c.tenantCustomers.list({ tenantId: 0 }),
    ];
    for (const result of await Promise.allSettled(inputs)) {
      expect(result.status).toBe("rejected");
      if (result.status === "rejected")
        expect(result.reason.code).toBe("BAD_REQUEST");
    }
    expect(db.updateTenant).not.toHaveBeenCalled();
    expect(db.updateUserMembership).not.toHaveBeenCalled();
  });
  it("scopes bounded audit and decision lookup and strips raw evidence", async () => {
    vi.mocked(db.getAuditLogs).mockResolvedValueOnce([
      {
        id: 1,
        tenantId: 4,
        action: "TEST",
        resource: "tenant",
        resourceId: "4",
        details: { secret: "PRIVATE" },
        ipAddress: "PRIVATE",
        createdAt: at,
      },
    ] as any);
    const staff = caller(actor("analyst"));
    const result = await staff.compliance.auditLogs({
      query: "TEST",
      limit: 10,
      offset: 2,
    });
    expect(db.getAuditLogs).toHaveBeenCalledWith(4, 10, 2, "TEST");
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
    await staff.aiAdvisory.decisions({
      decisionId: "synthetic-id",
      limit: 8,
      offset: 1,
      query: "credit",
    });
    expect(db.getAiDecisions).toHaveBeenCalledWith(
      4,
      8,
      1,
      "synthetic-id",
      "credit"
    );
  });
});

describe("allowlisted minimized DTOs", () => {
  it("never forwards identifiers, profile secrets or arbitrary nested fields", () => {
    const base = {
      id: 1,
      tenantId: 4,
      bvn: "12345678901",
      nin: "98765432101",
      accountNumber: "0123456789",
      phone: "08012345678",
      email: "private@example.invalid",
      firstName: "Private",
      lastName: "Customer",
      inputData: { secret: "PRIVATE" },
      outputData: { secret: "PRIVATE" },
      config: { token: "PRIVATE" },
      ipAddress: "PRIVATE",
      sessionId: "PRIVATE",
      fileUrl: "PRIVATE",
      apiBaseUrl: "PRIVATE",
      details: { secret: "PRIVATE" },
      minimisedInput: { secret: "PRIVATE" },
      responseData: { secret: "PRIVATE" },
      createdAt: at,
    };
    for (const map of [
      dto.customerDto,
      dto.transactionDto,
      dto.sessionDto,
      dto.eventDto,
      dto.dataSourceDto,
      dto.auditDto,
      dto.decisionDto,
      dto.tenantDto,
      dto.reportDto,
      dto.billingDto,
    ] as Array<(v: any) => unknown>) {
      const output = JSON.stringify(map(base));
      for (const secret of [
        "12345678901",
        "98765432101",
        "0123456789",
        "08012345678",
        "private@example.invalid",
        "PRIVATE",
      ])
        expect(output).not.toContain(secret);
    }
    expect(dto.customerDto(base as any)).not.toHaveProperty("bvn");
    expect(dto.maskIdentifier("1234")).toBe("••••");
    expect(dto.maskIdentifier("12345678")).toBe("••••5678");
    expect(dto.maskIdentifier(null)).toBeNull();
  });
});
