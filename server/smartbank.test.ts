import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter, buildFallbackChatMessages, resolveTenantScope } from "./routers";
import { DEACTIVATED_ERR_MSG } from "./_core/trpc";

// A database is optional locally so the suite stays runnable. CI provisions
// MySQL, and the guard in the "test environment" block makes sure the
// database-backed cases are never quietly skipped there.
const hasDatabase = Boolean(process.env.DATABASE_URL);
import type { TrpcContext } from "./_core/context";
import { afterEach, beforeEach } from "vitest";
import { customerByIdQuery, getDb, setAiDecisionAuditWriterForTesting } from "./db";
import { drizzle } from "drizzle-orm/mysql2";
import { MlGateway, setMlGatewayForTesting } from "./mlGateway";
import { randomUUID } from "node:crypto";

// ─── Context factories ────────────────────────────────────────────────────────
function makeClearedCookies() {
  const cleared: Array<{ name: string; options: Record<string, unknown> }> = [];
  return { cleared, clearCookie: (name: string, options: Record<string, unknown>) => cleared.push({ name, options }) };
}

function makeCtx(
  role: "platform_owner" | "tenant_admin" | "analyst" | "user" | "admin" = "platform_owner",
  tenantId: number | null = 4,
): TrpcContext {
  const { clearCookie } = makeClearedCookies();
  return {
    user: {
      id: 1,
      openId: "test-open-id",
      email: "admin@smartbankAI.com",
      name: "Test Admin",
      loginMethod: "manus",
      role,
      tenantId,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie } as TrpcContext["res"],
  };
}

function makePublicCtx(): TrpcContext {
  const { clearCookie } = makeClearedCookies();
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie } as TrpcContext["res"],
  };
}

// Router tests exercise advisory workflows without relying on an external CI
// database. Each invocation still must call the append-only audit writer.
beforeEach(() => {
  setAiDecisionAuditWriterForTesting(async () => undefined);
});

afterEach(() => {
  setAiDecisionAuditWriterForTesting(undefined);
  setMlGatewayForTesting(undefined);
});

// ─── Auth ─────────────────────────────────────────────────────────────────────
describe("auth", () => {
  it("me returns null for unauthenticated user", async () => {
    const caller = appRouter.createCaller(makePublicCtx());
    const result = await caller.auth.me();
    expect(result).toBeNull();
  });

  it("me returns user for authenticated user", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.auth.me();
    expect(result).toBeTruthy();
    expect(result?.role).toBe("platform_owner");
  });

  it("logout clears session cookie", async () => {
    const { cleared, clearCookie } = makeClearedCookies();
    const ctx: TrpcContext = {
      user: makeCtx().user,
      req: { protocol: "https", headers: {} } as TrpcContext["req"],
      res: { clearCookie } as TrpcContext["res"],
    };
    const caller = appRouter.createCaller(ctx);
    const result = await caller.auth.logout();
    expect(result.success).toBe(true);
    expect(cleared.length).toBe(1);
    expect(cleared[0]?.options).toMatchObject({ maxAge: -1 });
  });
});

// ─── Platform stats ───────────────────────────────────────────────────────────
describe("platform.stats", () => {
  it("returns platform-level statistics", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const stats = await caller.platform.stats();
    // Fields from getPlatformStats: tenantCount, userCount, txCount, alertCount
    expect(stats).toHaveProperty("tenantCount");
    expect(stats).toHaveProperty("userCount");
    expect(typeof stats.tenantCount).toBe("number");
  });
});

// ─── Tenants ──────────────────────────────────────────────────────────────────
describe("tenants", () => {
  it("list returns an array", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const tenants = await caller.tenants.list();
    expect(Array.isArray(tenants)).toBe(true);
  });

  it("stats returns tenant statistics object", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const stats = await caller.tenants.stats();
    expect(stats).toHaveProperty("total");
    expect(stats).toHaveProperty("active");
    expect(stats).toHaveProperty("trial");
    expect(stats).toHaveProperty("suspended");
  });

  it("analyst role cannot create tenants (FORBIDDEN)", async () => {
    const caller = appRouter.createCaller(makeCtx("analyst"));
    await expect(
      caller.tenants.create({
        name: "Test Bank",
        slug: "test-bank",
        contactEmail: "test@bank.com",
        subscriptionTier: "starter",
      })
    ).rejects.toThrow();
  });

  it("platform_owner can create a tenant when an integration database is available", async () => {
    if (!(await getDb())) return;
    const caller = appRouter.createCaller(makeCtx("platform_owner"));
    const result = await caller.tenants.create({
      name: "Acme MFB",
      slug: `acme-mfb-${Date.now()}`,
      contactEmail: "admin@acmemfb.com",
      subscriptionTier: "growth",
    });
    expect(result).toHaveProperty("id");
    expect(result.name).toBe("Acme MFB");
  });
});

// ─── Agents ───────────────────────────────────────────────────────────────────
describe("agents", () => {
  it("allMetrics returns array with 8 agents", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const metrics = await caller.agents.allMetrics();
    expect(Array.isArray(metrics)).toBe(true);
    expect(metrics.length).toBe(8);
  });

  it("each metric has required fields", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const metrics = await caller.agents.allMetrics();
    for (const m of metrics) {
      expect(m).toHaveProperty("agentName");
      expect(m).toHaveProperty("status");
      expect(m).toHaveProperty("uptimePercent");
      expect(m).toHaveProperty("latencyP99Ms");
    }
  });

  it("forTenant returns array for a given tenant", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const agents = await caller.agents.forTenant({ tenantId: 1 });
    expect(Array.isArray(agents)).toBe(true);
  });
});

// ─── Fraud ────────────────────────────────────────────────────────────────────
describe("fraud", () => {
  it("transactions returns array", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const txns = await caller.fraud.transactions({});
    expect(Array.isArray(txns)).toBe(true);
    expect(txns.length).toBeGreaterThan(0);
  });

  it("each transaction has riskScore and fraudStatus", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const txns = await caller.fraud.transactions({});
    for (const t of txns) {
      expect(t).toHaveProperty("riskScore");
      expect(t).toHaveProperty("fraudStatus");
    }
  });

  it("stats returns fraud statistics", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const stats = await caller.fraud.stats();
    expect(stats).toHaveProperty("totalScanned");
    expect(stats).toHaveProperty("flaggedToday");
    expect(stats).toHaveProperty("confirmedFraud");
  });
});

// ─── Credit ───────────────────────────────────────────────────────────────────
describe("credit", () => {
  it("applications returns array", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const apps = await caller.credit.applications({});
    expect(Array.isArray(apps)).toBe(true);
    expect(apps.length).toBeGreaterThan(0);
  });

  it("score returns a valid credit score between 300 and 850", async () => {
    const persistedAudits: Array<Record<string, unknown>> = [];
    setAiDecisionAuditWriterForTesting(async (data) => { persistedAudits.push(data); });
    try {
      const caller = appRouter.createCaller(makeCtx());
      const result = await caller.credit.score({
        applicantName: "Chidi Okeke",
        tenantId: 4,
        monthlyIncome: 250000,
        requestedAmount: 500000,
        employmentStatus: "employed",
        mobileMoneyScore: 75,
      });
      expect(result.score).toBeGreaterThanOrEqual(300);
      expect(result.score).toBeLessThanOrEqual(850);
      expect(["approve", "review", "decline"]).toContain(result.recommendation);
      expect(result.factors.length).toBeGreaterThan(0);
      expect(result.mlAdvisory.human_review_required).toBe(true);
      expect(result.mlAdvisory.status).toBe("unavailable");
      expect(persistedAudits).toHaveLength(1);
      expect(persistedAudits[0]?.decisionStatus).toBe("unavailable");
      expect(persistedAudits[0]?.humanReviewRequired).toBe(true);
    } finally {
      setAiDecisionAuditWriterForTesting(undefined);
    }
  });

  it("low income to loan ratio produces decline recommendation", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const result = await caller.credit.score({
      applicantName: "Low Income Applicant",
      monthlyIncome: 10000,
      requestedAmount: 5000000,
      employmentStatus: "unemployed",
      mobileMoneyScore: 10,
    });
    expect(["decline", "review"]).toContain(result.recommendation);
  });

  it("records a successful ML advisory result while retaining the human-review gate", async () => {
    const requestIds: string[] = [];
    const persistedAudits: Array<Record<string, unknown>> = [];
    const decisionId = randomUUID();
    setAiDecisionAuditWriterForTesting(async (data) => { persistedAudits.push(data); });
    setMlGatewayForTesting(new MlGateway({
      baseUrl: "https://ml.internal",
      serviceToken: "test-token",
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        requestIds.push(body.correlation_id);
        return new Response(JSON.stringify({
          contract_version: "2026-08-01",
          correlation_id: body.correlation_id,
          decision_id: decisionId,
          request_type: "credit_assessment",
          status: "advisory",
          recommendation: "REFER",
          confidence: 0.72,
          human_review_required: true,
          received_at: "2026-08-16T09:00:00.000Z",
          model: { agent: "credit_risk", model_version: "2026.08.1" },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      },
    }));

    try {
      const caller = appRouter.createCaller(makeCtx());
      const result = await caller.credit.score({
        applicantName: "Test Customer",
        customerId: "customer-100",
        tenantId: 4,
        monthlyIncome: 250000,
        requestedAmount: 500000,
        employmentStatus: "salaried",
        mobileMoneyScore: 75,
      });

      expect(requestIds).toHaveLength(1);
      expect(result.mlAdvisory.status).toBe("advisory");
      expect(result.mlAdvisory.human_review_required).toBe(true);

      expect(persistedAudits).toHaveLength(1);
      expect(persistedAudits[0]?.decisionStatus).toBe("advisory");
      expect(persistedAudits[0]?.contractVersion).toBe("2026-08-01");
    } finally {
      setMlGatewayForTesting(undefined);
      setAiDecisionAuditWriterForTesting(undefined);
    }
  });
});

// ─── Compliance ───────────────────────────────────────────────────────────────
describe("compliance", () => {
  it("reports returns array with CBN report types", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const reports = await caller.compliance.reports({});
    expect(Array.isArray(reports)).toBe(true);
    expect(reports.length).toBeGreaterThan(0);
    const hasCBN = reports.some((r) => (r as any).reportType?.includes("CBN"));
    expect(hasCBN).toBe(true);
  });

  it("amlAlerts returns array", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const alerts = await caller.compliance.amlAlerts({});
    expect(Array.isArray(alerts)).toBe(true);
  });

  it("auditLogs returns array", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const logs = await caller.compliance.auditLogs({});
    expect(Array.isArray(logs)).toBe(true);
  });
});

// ─── Advisory workflow audit coverage ─────────────────────────────────────────
describe("advisory workflows", () => {
  it("binds tenant-scoped advisory requests to the authenticated tenant", async () => {
    const caller = appRouter.createCaller(makeCtx("tenant_admin", 4));
    const payload = {
      customer_id: "customer-4",
      products_held: ["Savings"],
      channel_preference: "mobile" as const,
      account_age_months: 12,
    };

    await expect(caller.aiAdvisory.recommendation({ tenantId: 5, payload }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.aiAdvisory.assistant({
      tenantId: 5,
      payload: { session_id: "session-4", message: "Show my account options" },
    })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("does not duplicate the current user turn in a fallback LLM conversation", () => {
    const messages = buildFallbackChatMessages(
      "system instructions",
      [
        { role: "user", content: "Current question" },
        { role: "assistant", content: "Earlier answer" },
        { role: "user", content: "Earlier question" },
      ],
      "Current question",
    );

    expect(messages.filter((message) => message.role === "user" && message.content === "Current question"))
      .toHaveLength(1);
    expect(messages.at(-1)).toEqual({ role: "user", content: "Current question" });
  });

  it("persists advisory audit evidence for fraud, AML, recommendation, and assistant flows", async () => {
    const persistedAudits: Array<Record<string, unknown>> = [];
    setAiDecisionAuditWriterForTesting(async (data) => { persistedAudits.push(data); });
    setMlGatewayForTesting(new MlGateway({
      baseUrl: "https://ml.internal",
      serviceToken: "test-token",
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({
          contract_version: "2026-08-01",
          correlation_id: body.correlation_id,
          decision_id: randomUUID(),
          request_type: body.request_type,
          status: "advisory",
          recommendation: "REFER",
          confidence: 0.7,
          human_review_required: true,
          received_at: "2026-08-16T09:00:00.000Z",
          model: { agent: body.request_type, model_version: "2026.08.1" },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      },
    }));

    try {
      const caller = appRouter.createCaller(makeCtx("platform_owner"));
      const transactionPayload = {
        transaction_id: `TXN-${Date.now()}`,
        amount_ngn: 125000,
        channel: "mobile" as const,
        hour_of_day: 10,
        day_of_week: 2,
      };
      const [fraud, aml, recommendation, assistant] = await Promise.all([
        caller.fraud.assess({ tenantId: 4, payload: transactionPayload }),
        caller.compliance.analyseTransaction({ tenantId: 4, payload: transactionPayload }),
        caller.aiAdvisory.recommendation({
          tenantId: 4,
          payload: {
            customer_id: `customer-${Date.now()}`,
            products_held: ["Savings"],
            channel_preference: "mobile",
            account_age_months: 12,
          },
        }),
        caller.aiAdvisory.assistant({
          tenantId: 4,
          payload: { session_id: `session-${Date.now()}`, message: "Show available account options" },
        }),
      ]);

      for (const result of [fraud, aml, recommendation, assistant]) {
        expect(result.status).toBe("advisory");
        expect(result.human_review_required).toBe(true);
      }

      const decisionIds = [fraud, aml, recommendation, assistant].map((result) => result.decision_id);
      expect(persistedAudits).toHaveLength(4);
      expect(new Set(persistedAudits.map((audit) => audit.decisionId))).toEqual(new Set(decisionIds));
      for (const audit of persistedAudits) {
        expect(audit.humanReviewRequired).toBe(true);
        expect(audit.decisionStatus).toBe("advisory");
      }
    } finally {
      setMlGatewayForTesting(undefined);
      setAiDecisionAuditWriterForTesting(undefined);
    }
  });
});

// ─── Billing ──────────────────────────────────────────────────────────────────
describe("billing", () => {
  it("summary returns MRR and ARR", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const summary = await caller.billing.summary();
    expect(summary.mrr).toBeGreaterThan(0);
    expect(summary.arr).toBeGreaterThan(0);
    expect(summary.activeSubscriptions).toBeGreaterThan(0);
  });

  it("invoices returns array", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const invoices = await caller.billing.invoices({});
    expect(Array.isArray(invoices)).toBe(true);
    expect(invoices.length).toBeGreaterThan(0);
  });
});

// ─── Chat ─────────────────────────────────────────────────────────────────────
describe("chat", () => {
  it("history returns array for authenticated user", async () => {
    const caller = appRouter.createCaller(makeCtx());
    const history = await caller.chat.history();
    expect(Array.isArray(history)).toBe(true);
  });

  it("unauthenticated user cannot access chat history", async () => {
    const caller = appRouter.createCaller(makePublicCtx());
    await expect(caller.chat.history()).rejects.toThrow();
  });
});

// ─── Users ────────────────────────────────────────────────────────────────────
describe("users", () => {
  it("list requires admin role", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(caller.users.list()).rejects.toThrow();
  });

  it("platform_owner can list users", async () => {
    const caller = appRouter.createCaller(makeCtx("platform_owner"));
    const userList = await caller.users.list();
    expect(Array.isArray(userList)).toBe(true);
  });

  it("analyst cannot update user roles", async () => {
    const caller = appRouter.createCaller(makeCtx("analyst"));
    await expect(
      caller.users.updateRole({ userId: 2, role: "tenant_admin" })
    ).rejects.toThrow();
  });
});

// ─── Tenant isolation for reads ───────────────────────────────────────────────
// Advisory writes were already scoped. Reads were not: a tenant user could name
// another bank and read its customers, including BVN and NIN. These cover the
// read surface, which had no negative-authorisation tests at all.
describe("tenant isolation", () => {
  describe("resolveTenantScope", () => {
    it("pins a tenant user to their own tenant when none is requested", () => {
      expect(resolveTenantScope({ role: "analyst", tenantId: 7 })).toBe(7);
    });

    it("allows a tenant user to name their own tenant", () => {
      expect(resolveTenantScope({ role: "tenant_admin", tenantId: 7 }, 7)).toBe(7);
    });

    it("refuses a tenant user naming a different tenant", () => {
      expect(() => resolveTenantScope({ role: "tenant_admin", tenantId: 7 }, 9)).toThrow(
        /Cross-tenant access is not permitted/,
      );
    });

    it("refuses an account with no tenant assignment", () => {
      expect(() => resolveTenantScope({ role: "user", tenantId: null })).toThrow(/No tenant is assigned/);
    });

    it("lets platform staff name any tenant", () => {
      expect(resolveTenantScope({ role: "platform_owner", tenantId: null }, 9)).toBe(9);
    });

    it("gives platform staff estate-wide scope when no tenant is named", () => {
      expect(resolveTenantScope({ role: "platform_owner", tenantId: null })).toBeNull();
    });

    it("treats a malformed or non-positive tenant id as unspecified", () => {
      // The middleware reads raw input before zod, so it must not trust its type.
      expect(resolveTenantScope({ role: "platform_owner", tenantId: null }, 0)).toBeNull();
      expect(resolveTenantScope({ role: "platform_owner", tenantId: null }, "9")).toBeNull();
      expect(resolveTenantScope({ role: "analyst", tenantId: 7 }, "9")).toBe(7);
    });
  });

  describe("cross-tenant reads are refused", () => {
    const victim = 9;
    const tenantAdmin = () => appRouter.createCaller(makeCtx("tenant_admin", 7));
    const analyst = () => appRouter.createCaller(makeCtx("analyst", 7));

    it("customer list, which carries BVN and NIN", async () => {
      await expect(tenantAdmin().tenantCustomers.list({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("customer detail", async () => {
      await expect(tenantAdmin().tenantCustomers.byId({ id: 1, tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("customer statistics", async () => {
      await expect(analyst().tenantCustomers.stats({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("transaction ledger", async () => {
      await expect(analyst().fraud.transactions({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("AML alerts", async () => {
      await expect(analyst().compliance.amlAlerts({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("audit trail", async () => {
      await expect(tenantAdmin().compliance.auditLogs({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("billing records", async () => {
      await expect(tenantAdmin().billing.records({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("channel sessions", async () => {
      await expect(analyst().tenantChannels.sessions({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("tenant overview", async () => {
      await expect(tenantAdmin().tenantOverview.summary({ tenantId: victim })).rejects.toThrow(/Cross-tenant/);
    });

    it("agent configuration changes", async () => {
      await expect(
        tenantAdmin().agents.toggle({ tenantId: victim, agentName: "Fraud Detection", isEnabled: false }),
      ).rejects.toThrow(/Cross-tenant/);
    });
  });

  describe("unassigned accounts hold no tenant data", () => {
    it("a retail user with no tenant cannot read a tenant ledger", async () => {
      const caller = appRouter.createCaller(makeCtx("user", null));
      await expect(caller.tenantCustomers.transactions({ tenantId: 1 })).rejects.toThrow(/No tenant is assigned/);
    });
  });

  describe("estate-wide aggregates stay owner-only", () => {
    it("a tenant admin cannot list every tenant", async () => {
      const caller = appRouter.createCaller(makeCtx("tenant_admin", 7));
      await expect(caller.tenants.list()).rejects.toThrow(/Platform owner access required/);
    });

    it("a tenant admin cannot read platform statistics", async () => {
      const caller = appRouter.createCaller(makeCtx("tenant_admin", 7));
      await expect(caller.platform.stats()).rejects.toThrow(/Platform owner access required/);
    });
  });

  describe("platform staff retain estate-wide access", () => {
    it("may read a named tenant", async () => {
      const caller = appRouter.createCaller(makeCtx("platform_owner", null));
      await expect(caller.tenantCustomers.list({ tenantId: 9 })).resolves.toBeDefined();
    });

    it("may read across the estate", async () => {
      const caller = appRouter.createCaller(makeCtx("platform_owner", null));
      await expect(caller.compliance.auditLogs({})).resolves.toBeDefined();
    });
  });

  describe("credit scoring never fabricates a tenant", () => {
    it("writes no advisory audit when the caller has no tenant", async () => {
      const persistedAudits: Array<Record<string, unknown>> = [];
      setAiDecisionAuditWriterForTesting(async (data) => { persistedAudits.push(data); });
      try {
        // Previously the input defaulted to tenant 4, so an unassigned caller
        // produced an immutable audit record attributed to that tenant.
        const caller = appRouter.createCaller(makeCtx("user", null));
        const result = await caller.credit.score({
          applicantName: "Unassigned Caller",
          monthlyIncome: 250000,
          requestedAmount: 500000,
          employmentStatus: "employed",
        });
        expect(result.score).toBeGreaterThanOrEqual(300);
        expect(result.mlAdvisory).toBeNull();
        expect(persistedAudits).toHaveLength(0);
      } finally {
        setAiDecisionAuditWriterForTesting(undefined);
      }
    });

    it("refuses a credit advisory for a tenant the caller does not belong to", async () => {
      const caller = appRouter.createCaller(makeCtx("tenant_admin", 7));
      await expect(
        caller.credit.score({
          applicantName: "Cross Tenant",
          tenantId: 9,
          monthlyIncome: 250000,
          requestedAmount: 500000,
          employmentStatus: "employed",
        }),
      ).rejects.toThrow(/Cross-tenant/);
    });
  });
});

// ─── Account deactivation ─────────────────────────────────────────────────────
// Sessions last a year. Deactivating an account must revoke access on the next
// request rather than when the cookie eventually expires.
describe("deactivated accounts", () => {
  function deactivated(role: "platform_owner" | "tenant_admin" | "analyst" | "user" | "admin", tenantId: number | null = 7) {
    const ctx = makeCtx(role, tenantId);
    return { ...ctx, user: { ...ctx.user!, isActive: false } };
  }

  it("cannot read customer records, including BVN and NIN", async () => {
    const caller = appRouter.createCaller(deactivated("tenant_admin"));
    await expect(caller.tenantCustomers.list({ tenantId: 7 })).rejects.toThrow(DEACTIVATED_ERR_MSG);
  });

  it("cannot read the audit trail", async () => {
    const caller = appRouter.createCaller(deactivated("tenant_admin"));
    await expect(caller.compliance.auditLogs({ tenantId: 7 })).rejects.toThrow(DEACTIVATED_ERR_MSG);
  });

  it("cannot request an AI advisory", async () => {
    const caller = appRouter.createCaller(deactivated("tenant_admin"));
    await expect(
      caller.fraud.assess({
        tenantId: 7,
        payload: { transaction_id: "t-1", amount_ngn: 1000, channel: "mobile", hour_of_day: 9, day_of_week: 1 },
      }),
    ).rejects.toThrow(DEACTIVATED_ERR_MSG);
  });

  it("loses platform-owner powers too", async () => {
    const caller = appRouter.createCaller(deactivated("platform_owner", null));
    await expect(caller.tenants.list()).rejects.toThrow(DEACTIVATED_ERR_MSG);
  });

  it("fails closed when the record does not say the account is active", async () => {
    const ctx = makeCtx("tenant_admin", 7);
    const { isActive: _omitted, ...withoutFlag } = ctx.user!;
    const caller = appRouter.createCaller({ ...ctx, user: withoutFlag as typeof ctx.user });
    await expect(caller.tenantCustomers.list({ tenantId: 7 })).rejects.toThrow(DEACTIVATED_ERR_MSG);
  });

  it("can still learn who it is, so the interface can explain the refusal", async () => {
    const caller = appRouter.createCaller(deactivated("tenant_admin"));
    const me = await caller.auth.me();
    expect(me?.isActive).toBe(false);
  });
});

// ─── Customer lookup by id ────────────────────────────────────────────────────
// The router refuses a mismatched tenant before the query runs, so router tests
// alone never reach the database predicate. These pin the predicate itself.
describe("customer lookup by id", () => {
  it("binds the lookup to the caller's tenant in the generated SQL", () => {
    // toSQL() builds the statement without connecting, so this runs without a database.
    const db = drizzle("mysql://unused:unused@127.0.0.1:1/unused");
    const { sql, params } = customerByIdQuery(db, 5, 7).toSQL();
    expect(sql).toMatch(/`customers`\.`id` = \?/);
    expect(sql).toMatch(/`customers`\.`tenantId` = \?/);
    expect(params).toEqual(expect.arrayContaining([5, 7]));
  });

  it("lets platform staff open a customer within a named tenant", async () => {
    // The detail page used to omit the tenant, so this threw BAD_REQUEST for
    // platform staff and an existing customer showed as "not found".
    const caller = appRouter.createCaller(makeCtx("platform_owner", null));
    await caller.tenantCustomers.byId({ id: 1, tenantId: 9 });
  });

  it.skipIf(!process.env.DATABASE_URL)(
    "returns nothing for another tenant's customer requested by id alone",
    async () => {
      const db = await getDb();
      const { customers } = await import("../drizzle/schema");
      const { inArray } = await import("drizzle-orm");
      const stamp = Date.now();
      const rows = [1001, 1002].map((tenantId) => ({
        tenantId,
        customerId: `isolation-${tenantId}-${stamp}`,
        firstName: "Isolation",
        lastName: `Tenant ${tenantId}`,
        accountNumber: `${tenantId}${String(stamp).slice(-6)}`,
      }));
      await db!.insert(customers).values(rows);
      const inserted = await db!
        .select({ id: customers.id, tenantId: customers.tenantId })
        .from(customers)
        .where(inArray(customers.customerId, rows.map((r) => r.customerId)));
      const other = inserted.find((r) => r.tenantId === 1002)!;
      const own = inserted.find((r) => r.tenantId === 1001)!;
      try {
        // A tenant 1001 user asks for tenant 1002's customer by id, naming only their own tenant.
        const caller = appRouter.createCaller(makeCtx("tenant_admin", 1001));
        await expect(caller.tenantCustomers.byId({ id: other.id, tenantId: 1001 })).resolves.toBeUndefined();
        await expect(caller.tenantCustomers.byId({ id: own.id, tenantId: 1001 })).resolves.toMatchObject({ id: own.id });
      } finally {
        await db!.delete(customers).where(inArray(customers.id, inserted.map((r) => r.id)));
      }
    },
  );
});

// ─── Test environment ─────────────────────────────────────────────────────────
describe("test environment", () => {
  it("CI provides a database, so database-backed cases are never skipped there", () => {
    // Without this, a MySQL service that failed to start would silently turn
    // every database test into an early return and still report green.
    if (process.env.CI) expect(hasDatabase).toBe(true);
  });
});
