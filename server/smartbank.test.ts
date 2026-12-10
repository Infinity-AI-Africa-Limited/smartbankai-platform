import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { TrpcContext } from "./_core/context";
import { MlGateway, setMlGatewayForTesting } from "./mlGateway";

// Explicit synthetic repository doubles, never a DATABASE_URL-dependent integration test.
vi.mock("./db", async importOriginal => {
  const original = await importOriginal<typeof import("./db")>();
  return {
    ...original,
    getTenantById: vi.fn(async (id: number) => ({
      id,
      name: "Synthetic tenant",
      status: "active",
      updatedAt: new Date(0),
    })),
    getPlatformStats: vi.fn(async () => ({
      tenantCount: 2,
      userCount: 3,
      txCount: 0,
      alertCount: 0,
      source: "sql_prototype",
    })),
    getAllTenants: vi.fn(async () => []),
    getAllUsers: vi.fn(async () => []),
    getTransactions: vi.fn(async () => []),
    getFlaggedTransactions: vi.fn(async () => []),
    getCreditApplications: vi.fn(async () => []),
    getComplianceReports: vi.fn(async () => []),
    getAmlAlerts: vi.fn(async () => []),
    getAuditLogs: vi.fn(async () => []),
    getBillingRecords: vi.fn(async () => []),
    getLatestAgentMetrics: vi.fn(async () => []),
    getTenantAgents: vi.fn(async () => []),
    getChatHistory: vi.fn(async () => []),
  };
});
import { appRouter } from "./routers";
import { setAiDecisionAuditWriterForTesting } from "./db";

function makeCtx(
  role:
    | "platform_owner"
    | "tenant_admin"
    | "analyst"
    | "user"
    | "admin" = "platform_owner",
  tenantId: number | null = 4
): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "synthetic-test",
      email: "synthetic@example.invalid",
      name: "Synthetic actor",
      loginMethod: "test",
      role,
      tenantId,
      isActive: true,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      lastSignedIn: new Date(0),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}
let audits: Array<Record<string, unknown>>;
beforeEach(() => {
  audits = [];
  setAiDecisionAuditWriterForTesting(async data => {
    audits.push(data);
  });
  setMlGatewayForTesting(new MlGateway({ baseUrl: "", serviceToken: "" }));
});
afterEach(() => {
  setAiDecisionAuditWriterForTesting(undefined);
  setMlGatewayForTesting(undefined);
});

const creditInput = {
  tenantId: 4,
  customerId: "synthetic-customer-4",
  applicantName: "Synthetic applicant",
  monthlyIncome: 250000,
  requestedAmount: 500000,
  employmentStatus: "salaried",
  mobileMoneyScore: 75,
};
const txPayload = {
  transaction_id: "synthetic-tx",
  amount_ngn: 125000,
  channel: "mobile" as const,
  hour_of_day: 10,
  day_of_week: 2,
};

describe("legacy auth and honest source semantics", () => {
  it("returns null for unauthenticated/inactive users and only safe authentication fields", async () => {
    const publicCtx = makeCtx();
    publicCtx.user = null;
    expect(await appRouter.createCaller(publicCtx).auth.me()).toBeNull();
    const inactive = makeCtx();
    inactive.user!.isActive = false;
    expect(await appRouter.createCaller(inactive).auth.me()).toBeNull();
    const result = await appRouter.createCaller(makeCtx()).auth.me();
    expect(result?.role).toBe("platform_owner");
    expect(result).not.toHaveProperty("openId");
    expect(result?.email).not.toBe("synthetic@example.invalid");
  });
  it("clears the session cookie without requiring active membership", async () => {
    const ctx = makeCtx();
    ctx.user!.isActive = false;
    expect(await appRouter.createCaller(ctx).auth.logout()).toEqual({
      success: true,
    });
    expect(ctx.res.clearCookie).toHaveBeenCalledOnce();
  });
  it("returns observed counts and does not invent records, health or invoices", async () => {
    const caller = appRouter.createCaller(makeCtx());
    expect(await caller.platform.stats()).toMatchObject({
      tenantCount: 2,
      txCount: 0,
    });
    for (const rows of await Promise.all([
      caller.fraud.transactions({}),
      caller.fraud.flagged({}),
      caller.credit.applications({}),
      caller.compliance.reports({}),
      caller.compliance.amlAlerts({}),
      caller.billing.records({}),
      caller.billing.invoices({}),
      caller.agents.allMetrics(),
    ]))
      expect(rows).toEqual([]);
    expect(await caller.agents.forTenant({ tenantId: 4 })).toHaveLength(8);
  });
  it("does not present missing configured agent rows as saved or live", async () => {
    const agents = await appRouter
      .createCaller(makeCtx())
      .agents.forTenant({ tenantId: 4 });
    for (const agent of agents)
      expect(agent).toMatchObject({
        isEnabled: false,
        configured: false,
        integrationStatus: "disconnected",
      });
  });
  it("denies tenant administrators global owner directory access", async () => {
    const caller = appRouter.createCaller(makeCtx("tenant_admin"));
    await expect(caller.tenants.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.users.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.platform.stats()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("credit advisory retains audit contract without inventing decisions", () => {
  it("returns no fake score/approval/confidence when ML is disconnected and still persists unavailable evidence", async () => {
    const result = await appRouter
      .createCaller(makeCtx())
      .credit.score(creditInput);
    expect(result).toMatchObject({
      score: null,
      recommendation: "review",
      confidence: null,
      factors: [],
      humanReviewRequired: true,
      mlAdvisory: { status: "unavailable", human_review_required: true },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      decisionStatus: "unavailable",
      humanReviewRequired: true,
      tenantId: 4,
    });
    expect(JSON.stringify(audits)).not.toContain(creditInput.applicantName);
  });
  it("low income cannot produce a locally fabricated decline", async () => {
    const result = await appRouter
      .createCaller(makeCtx())
      .credit.score({
        ...creditInput,
        monthlyIncome: 10000,
        requestedAmount: 5000000,
        employmentStatus: "unemployed",
        mobileMoneyScore: 10,
      });
    expect(result.score).toBeNull();
    expect(result.recommendation).toBe("review");
  });
  it("rejects missing tenant/customer references instead of falling back to tenant 4", async () => {
    const { tenantId, customerId, ...unsafeOldInput } = creditInput;
    await expect(
      appRouter
        .createCaller(makeCtx())
        .credit.score(unsafeOldInput as typeof creditInput)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(audits).toHaveLength(0);
  });
  it("requires durable audit success before returning even a disconnected advisory", async () => {
    setAiDecisionAuditWriterForTesting(async () => {
      throw new Error("synthetic SQL unavailable");
    });
    await expect(
      appRouter.createCaller(makeCtx()).credit.score(creditInput)
    ).rejects.toThrow("synthetic SQL unavailable");
  });
});

function configuredGateway() {
  return new MlGateway({
    baseUrl: "https://ml.synthetic.invalid",
    serviceToken: "synthetic-test-only",
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          contract_version: "2026-08-01",
          correlation_id: body.correlation_id,
          decision_id: randomUUID(),
          request_type: body.request_type,
          status: "advisory",
          recommendation: "REFER",
          confidence: 0.72,
          human_review_required: true,
          received_at: "2026-08-16T09:00:00.000Z",
          model: { agent: body.request_type, model_version: "synthetic" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });
}
describe("preserved append-only ML gateway workflow contracts", () => {
  it("persists successful credit advisory and keeps human review mandatory", async () => {
    setMlGatewayForTesting(configuredGateway());
    const result = await appRouter
      .createCaller(makeCtx())
      .credit.score(creditInput);
    expect(result.mlAdvisory.status).toBe("advisory");
    expect(result.mlAdvisory.human_review_required).toBe(true);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      decisionStatus: "advisory",
      contractVersion: "2026-08-01",
    });
    expect(result.score).toBeNull();
  });
  it("binds advisory tenant requests to staff membership and denies customers", async () => {
    const caller = appRouter.createCaller(makeCtx("tenant_admin", 4));
    const payload = {
      customer_id: "synthetic-customer",
      products_held: ["Savings"],
      channel_preference: "mobile" as const,
      account_age_months: 12,
    };
    await expect(
      caller.aiAdvisory.recommendation({ tenantId: 5, payload })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller.aiAdvisory.assistant({
        tenantId: 5,
        payload: { session_id: "session-4", message: "Show account options" },
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      appRouter
        .createCaller(makeCtx("user", 4))
        .aiAdvisory.recommendation({ tenantId: 4, payload })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(audits).toHaveLength(0);
  });
  it("persists fraud, AML, recommendation and assistant evidence with redacted chat input", async () => {
    setMlGatewayForTesting(configuredGateway());
    const caller = appRouter.createCaller(makeCtx());
    const results = await Promise.all([
      caller.fraud.assess({ tenantId: 4, payload: txPayload }),
      caller.compliance.analyseTransaction({ tenantId: 4, payload: txPayload }),
      caller.aiAdvisory.recommendation({
        tenantId: 4,
        payload: {
          customer_id: "synthetic-customer",
          products_held: ["Savings"],
          channel_preference: "mobile",
          account_age_months: 12,
        },
      }),
      caller.aiAdvisory.assistant({
        tenantId: 4,
        payload: {
          session_id: "synthetic-session",
          message: "PRIVATE CONTENT 0123456789",
        },
      }),
    ]);
    expect(audits).toHaveLength(4);
    expect(new Set(audits.map(a => a.decisionId))).toEqual(
      new Set(results.map(r => r.decision_id))
    );
    for (const result of results)
      expect(result).toMatchObject({
        status: "advisory",
        human_review_required: true,
      });
    const chat = audits.find(a => a.requestType === "chat");
    expect(chat?.minimisedInput).toMatchObject({ message_redacted: true });
    expect(JSON.stringify(chat?.minimisedInput)).not.toContain(
      "PRIVATE CONTENT"
    );
  });
  it("never invokes generic chat fallback or claims an unperformed report", async () => {
    const caller = appRouter.createCaller(makeCtx());
    await expect(
      caller.chat.send({ message: "Synthetic question", tenantId: 4 })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(
      caller.compliance.generateReport({
        tenantId: 4,
        reportType: "Synthetic",
        period: "2026-12",
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(audits).toHaveLength(0);
  });
});
