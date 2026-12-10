import { eq, desc, and, or, asc, count, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  users,
  tenants,
  InsertTenant,
  tenantAgents,
  agentMetrics,
  transactions,
  creditApplications,
  complianceReports,
  amlAlerts,
  auditLogs,
  billingRecords,
  chatMessages,
  agentTypes,
  customers,
  channelSessions,
  agentEvents,
  dataSources,
  aiDecisionAudits,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { TRPCError } from "@trpc/server";
import { requireOwner, isOwnerRole, assertMembershipChange } from "./access";
import type { User } from "../drizzle/schema";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Connection initialization failed");
      _db = null;
    }
  }
  return _db;
}

/** Explicit synthetic SQL adapter seam for unit tests; never enabled by production code. */
export function setDbForTesting(db: ReturnType<typeof drizzle> | null) {
  if (process.env.NODE_ENV !== "test" && process.env.VITEST !== "true")
    throw new Error("SQL overrides are test-only");
  _db = db;
}

/** Legacy operations must not disguise missing persistence as an empty dataset. */
export async function requireDb() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "SQL persistence is unavailable.",
    });
  return db;
}
function boundedLimit(n: number, max = 100) {
  return Math.min(max, Math.max(1, Math.trunc(n) || 1));
}
function boundedOffset(n: number) {
  return Math.min(10000, Math.max(0, Math.trunc(n) || 0));
}

// ─── Users ────────────────────────────────────────────────────────────────────
export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await requireDb();

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {
    updatedAt: sql`${users.updatedAt}`,
  };

  const textFields = ["name", "email", "loginMethod"] as const;
  textFields.forEach(field => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  });

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    // Existing roles are changed only by the audited membership transaction.
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "platform_owner";
  }

  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db
    .insert(users)
    .values(values)
    .onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await requireDb();
  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);
  return result[0];
}

export async function getAllUsers() {
  const db = await requireDb();
  return db
    .select()
    .from(users)
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(500);
}

// ─── Tenants ──────────────────────────────────────────────────────────────────
export async function getAllTenants() {
  const db = await requireDb();
  return db
    .select()
    .from(tenants)
    .orderBy(desc(tenants.createdAt), desc(tenants.id))
    .limit(500);
}

export async function getTenantById(id: number) {
  const db = await requireDb();
  const result = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, id))
    .limit(1);
  return result[0];
}

type SqlTransaction = Parameters<
  Parameters<NonNullable<Awaited<ReturnType<typeof getDb>>>["transaction"]>[0]
>[0];

async function lockOwners(tx: SqlTransaction, actor: User) {
  // A common ordered lock serializes all membership changes, including owner promotion.
  const owners = await tx
    .select()
    .from(users)
    .where(or(eq(users.role, "platform_owner"), eq(users.role, "admin")))
    .orderBy(asc(users.id))
    .for("update");
  const currentActor = owners.find(u => u.id === actor.id);
  requireOwner(currentActor);
  return { actor: currentActor!, owners };
}
function assertVersion(actual: Date, expected?: number) {
  if (expected !== undefined && actual.getTime() !== expected) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "This record changed. Reload before confirming again.",
    });
  }
}
function nextUpdatedAt(previous: Date) {
  // Existing timestamp columns have second precision; make the version monotonic.
  return new Date(
    Math.max(Math.floor(Date.now() / 1000) * 1000, previous.getTime() + 1000)
  );
}
function safeReason(reason: string) {
  const trimmed = reason.trim();
  if (trimmed.length < 8 || trimmed.length > 500)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A reason of 8–500 characters is required.",
    });
  return trimmed
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email redacted]")
    .replace(/\d{7,}/g, "[identifier redacted]");
}

export async function createTenant(data: InsertTenant, actor: User) {
  requireOwner(actor);
  const db = await requireDb();
  return db.transaction(async tx => {
    await lockOwners(tx, actor);
    // Explicit allowlist prevents future internal callers from provisioning unsafe fields.
    await tx
      .insert(tenants)
      .values({
        name: data.name,
        slug: data.slug,
        industry: data.industry,
        country: data.country,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        subscriptionTier: data.subscriptionTier,
        status: "trial",
      });
    const [tenant] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.slug, data.slug))
      .limit(1)
      .for("update");
    if (!tenant) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
    await tx
      .insert(tenantAgents)
      .values(
        agentTypes.map(agentName => ({
          tenantId: tenant.id,
          agentName,
          isEnabled: false,
          lastUpdatedBy: actor.id,
        }))
      );
    await tx
      .insert(auditLogs)
      .values({
        userId: actor.id,
        tenantId: tenant.id,
        action: "CREATE_TENANT",
        resource: "tenant",
        resourceId: String(tenant.id),
        details: { source: "internal_prototype", disabledAgents: 8 },
      });
    return tenant;
  });
}

export type TenantUpdate = Pick<
  Partial<InsertTenant>,
  "name" | "status" | "subscriptionTier" | "deploymentRegion"
>;
export async function updateTenant(
  id: number,
  data: TenantUpdate,
  actor: User,
  reason: string,
  expectedUpdatedAt?: number
) {
  requireOwner(actor);
  const auditReason = safeReason(reason);
  const db = await requireDb();
  return db.transaction(async tx => {
    await lockOwners(tx, actor);
    const [previous] = await tx
      .select()
      .from(tenants)
      .where(eq(tenants.id, id))
      .limit(1)
      .for("update");
    if (!previous)
      throw new TRPCError({ code: "NOT_FOUND", message: "Tenant not found." });
    assertVersion(previous.updatedAt, expectedUpdatedAt);
    const changes = Object.fromEntries(
      Object.entries(data).filter(
        ([key, value]) =>
          ["name", "status", "subscriptionTier", "deploymentRegion"].includes(
            key
          ) && value !== undefined
      )
    ) as TenantUpdate;
    if (!Object.keys(changes).length)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "No supported changes supplied.",
      });
    const updatedAt = nextUpdatedAt(previous.updatedAt);
    await tx
      .update(tenants)
      .set({ ...changes, updatedAt })
      .where(eq(tenants.id, id));
    await tx
      .insert(auditLogs)
      .values({
        userId: actor.id,
        tenantId: id,
        action: "UPDATE_TENANT",
        resource: "tenant",
        resourceId: String(id),
        details: {
          reason: auditReason,
          changedFields: Object.keys(changes),
          previousStatus: previous.status,
          status: changes.status ?? previous.status,
          source: "internal_prototype",
        },
      });
    return { ...previous, ...changes, updatedAt };
  });
}

export type MembershipUpdate = {
  userId: number;
  role: "platform_owner" | "tenant_admin" | "analyst" | "user";
  tenantId: number | null;
  isActive: boolean;
  reason: string;
  expectedUpdatedAt?: number;
};
export async function updateUserMembership(
  actor: User,
  input:
    | MembershipUpdate
    | {
        userId: number;
        role: MembershipUpdate["role"];
        reason: string;
        expectedUpdatedAt?: number;
      }
) {
  requireOwner(actor);
  const auditReason = safeReason(input.reason);
  const db = await requireDb();
  return db.transaction(async tx => {
    const { actor: currentActor, owners } = await lockOwners(tx, actor);
    const [target] = await tx
      .select()
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1)
      .for("update");
    if (!target)
      throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
    assertVersion(target.updatedAt, input.expectedUpdatedAt);
    const next = {
      role: input.role,
      tenantId:
        "tenantId" in input
          ? input.tenantId
          : isOwnerRole(input.role)
            ? null
            : target.tenantId,
      isActive: "isActive" in input ? input.isActive : target.isActive,
    };
    assertMembershipChange(
      currentActor,
      target,
      next,
      owners.filter(u => u.isActive).length
    );
    if (next.tenantId !== null) {
      const [tenant] = await tx
        .select()
        .from(tenants)
        .where(eq(tenants.id, next.tenantId))
        .limit(1)
        .for("update");
      if (!tenant)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Tenant not found.",
        });
      if (next.isActive && !["active", "trial"].includes(tenant.status))
        throw new TRPCError({
          code: "CONFLICT",
          message: "Active membership requires an active or trial tenant.",
        });
    }
    const updatedAt = nextUpdatedAt(target.updatedAt);
    await tx
      .update(users)
      .set({ ...next, updatedAt })
      .where(eq(users.id, target.id));
    // Record in both old and new tenant scopes when membership moves; no personal identifiers.
    const scopes = [...new Set([target.tenantId, next.tenantId])];
    await tx
      .insert(auditLogs)
      .values(
        scopes.map(tenantId => ({
          userId: actor.id,
          tenantId,
          action: "UPDATE_USER_MEMBERSHIP",
          resource: "user",
          resourceId: String(target.id),
          details: {
            reason: auditReason,
            previousRole: target.role,
            role: next.role,
            isActive: next.isActive,
            tenantId: next.tenantId,
            previousTenantId: target.tenantId,
            source: "internal_prototype",
          },
        }))
      );
    return { ...target, ...next, updatedAt };
  });
}

export async function getTenantStats() {
  const db = await requireDb();
  const rows = await db
    .select({ status: tenants.status, cnt: count() })
    .from(tenants)
    .groupBy(tenants.status);
  const stats = {
    total: 0,
    active: 0,
    trial: 0,
    suspended: 0,
    inactive: 0,
    source: "sql_prototype" as const,
    asOf: Date.now(),
  };
  rows.forEach(r => {
    stats.total += Number(r.cnt);
    if (r.status === "active") stats.active = Number(r.cnt);
    if (r.status === "trial") stats.trial = Number(r.cnt);
    if (r.status === "suspended") stats.suspended = Number(r.cnt);
    if (r.status === "inactive") stats.inactive = Number(r.cnt);
  });
  return stats;
}

// ─── Tenant Agents ────────────────────────────────────────────────────────────
export async function getTenantAgents(tenantId: number) {
  const db = await requireDb();
  return db
    .select()
    .from(tenantAgents)
    .where(eq(tenantAgents.tenantId, tenantId));
}

export async function upsertTenantAgent(
  tenantId: number,
  agentName: string,
  isEnabled: boolean,
  config?: any
) {
  const db = await requireDb();
  const existing = await db
    .select()
    .from(tenantAgents)
    .where(
      and(
        eq(tenantAgents.tenantId, tenantId),
        eq(tenantAgents.agentName, agentName)
      )
    )
    .limit(1);
  if (existing.length > 0) {
    await db
      .update(tenantAgents)
      .set({ isEnabled, config: config ?? existing[0].config })
      .where(
        and(
          eq(tenantAgents.tenantId, tenantId),
          eq(tenantAgents.agentName, agentName)
        )
      );
  } else {
    await db
      .insert(tenantAgents)
      .values({ tenantId, agentName, isEnabled, config });
  }
}

export async function initTenantAgents(tenantId: number) {
  const db = await requireDb();
  for (const agentName of agentTypes) {
    const existing = await db
      .select()
      .from(tenantAgents)
      .where(
        and(
          eq(tenantAgents.tenantId, tenantId),
          eq(tenantAgents.agentName, agentName)
        )
      )
      .limit(1);
    if (existing.length === 0) {
      await db
        .insert(tenantAgents)
        .values({ tenantId, agentName, isEnabled: false });
    }
  }
}

// ─── Agent Metrics ────────────────────────────────────────────────────────────
export async function getLatestAgentMetrics(tenantId?: number) {
  const db = await requireDb();
  return db
    .select()
    .from(agentMetrics)
    .where(
      tenantId === undefined ? undefined : eq(agentMetrics.tenantId, tenantId)
    )
    .orderBy(desc(agentMetrics.recordedAt))
    .limit(50);
}

export async function upsertAgentMetric(
  data: typeof agentMetrics.$inferInsert
) {
  const db = await requireDb();
  await db.insert(agentMetrics).values(data);
}

// ─── Transactions ─────────────────────────────────────────────────────────────
export async function getTransactions(
  tenantId?: number,
  limit = 50,
  customerId?: number
) {
  const db = await requireDb();
  const q = db
    .select()
    .from(transactions)
    .orderBy(desc(transactions.createdAt))
    .limit(boundedLimit(limit));
  if (tenantId !== undefined || customerId !== undefined)
    return db
      .select()
      .from(transactions)
      .where(
        and(
          tenantId === undefined
            ? undefined
            : eq(transactions.tenantId, tenantId),
          customerId === undefined
            ? undefined
            : eq(transactions.customerId, customerId)
        )
      )
      .orderBy(desc(transactions.createdAt))
      .limit(boundedLimit(limit));
  return q;
}

export async function getFlaggedTransactions(tenantId?: number) {
  const db = await requireDb();
  const conditions = [sql`${transactions.fraudStatus} != 'clean'`];
  if (tenantId !== undefined)
    conditions.push(eq(transactions.tenantId, tenantId));
  return db
    .select()
    .from(transactions)
    .where(and(...conditions))
    .orderBy(desc(transactions.createdAt))
    .limit(100);
}

// ─── Credit Applications ──────────────────────────────────────────────────────
export async function getCreditApplications(tenantId?: number) {
  const db = await requireDb();
  if (tenantId !== undefined)
    return db
      .select()
      .from(creditApplications)
      .where(eq(creditApplications.tenantId, tenantId))
      .orderBy(desc(creditApplications.createdAt), desc(creditApplications.id))
      .limit(100);
  return db
    .select()
    .from(creditApplications)
    .orderBy(desc(creditApplications.createdAt), desc(creditApplications.id))
    .limit(100);
}

// ─── Compliance Reports ───────────────────────────────────────────────────────
export async function getComplianceReports(tenantId?: number) {
  const db = await requireDb();
  if (tenantId !== undefined)
    return db
      .select()
      .from(complianceReports)
      .where(eq(complianceReports.tenantId, tenantId))
      .orderBy(desc(complianceReports.createdAt), desc(complianceReports.id))
      .limit(100);
  return db
    .select()
    .from(complianceReports)
    .orderBy(desc(complianceReports.createdAt), desc(complianceReports.id))
    .limit(100);
}

// ─── AML Alerts ───────────────────────────────────────────────────────────────
export async function getAmlAlerts(tenantId?: number) {
  const db = await requireDb();
  if (tenantId !== undefined)
    return db
      .select()
      .from(amlAlerts)
      .where(eq(amlAlerts.tenantId, tenantId))
      .orderBy(desc(amlAlerts.createdAt), desc(amlAlerts.id))
      .limit(100);
  return db
    .select()
    .from(amlAlerts)
    .orderBy(desc(amlAlerts.createdAt), desc(amlAlerts.id))
    .limit(100);
}

// ─── Audit Logs ───────────────────────────────────────────────────────────────
export async function getAuditLogs(
  tenantId?: number,
  limit = 100,
  offset = 0,
  query?: string
) {
  const db = await requireDb();
  const text = query?.trim().slice(0, 100);
  // Literal metadata-only matching; never search raw audit details or identifiers.
  const conditions = [
    tenantId === undefined ? undefined : eq(auditLogs.tenantId, tenantId),
    text
      ? sql`(LOCATE(${text}, ${auditLogs.action}) > 0 OR LOCATE(${text}, ${auditLogs.resource}) > 0 OR LOCATE(${text}, ${auditLogs.resourceId}) > 0)`
      : undefined,
  ];
  return db
    .select()
    .from(auditLogs)
    .where(and(...conditions))
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(boundedLimit(limit))
    .offset(boundedOffset(offset));
}

export async function createAuditLog(data: typeof auditLogs.$inferInsert) {
  const db = await requireDb();
  await db.insert(auditLogs).values(data);
}

// ─── AI Decision Audits (append-only) ─────────────────────────────────────────
type AiDecisionAuditWriter = (
  data: typeof aiDecisionAudits.$inferInsert
) => Promise<void>;
let testAiDecisionAuditWriter: AiDecisionAuditWriter | undefined;

/** Test-only seam. Production advisory flows always use the append-only database writer. */
export function setAiDecisionAuditWriterForTesting(
  writer?: AiDecisionAuditWriter
) {
  if (process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    throw new Error("AI audit writer overrides are only permitted in tests");
  }
  testAiDecisionAuditWriter = writer;
}

export async function createAiDecisionAudit(
  data: typeof aiDecisionAudits.$inferInsert
) {
  if (testAiDecisionAuditWriter) {
    await testAiDecisionAuditWriter(data);
    return;
  }
  const db = await requireDb();
  await db.insert(aiDecisionAudits).values(data);
}

// ─── Billing ──────────────────────────────────────────────────────────────────
export async function getBillingRecords(tenantId?: number) {
  const db = await requireDb();
  if (tenantId !== undefined)
    return db
      .select()
      .from(billingRecords)
      .where(eq(billingRecords.tenantId, tenantId))
      .orderBy(desc(billingRecords.createdAt), desc(billingRecords.id))
      .limit(100);
  return db
    .select()
    .from(billingRecords)
    .orderBy(desc(billingRecords.createdAt), desc(billingRecords.id))
    .limit(100);
}

// ─── Chat Messages ────────────────────────────────────────────────────────────
export async function getChatHistory(userId: number, limit = 50) {
  const db = await requireDb();
  return db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.userId, userId))
    .orderBy(desc(chatMessages.createdAt))
    .limit(boundedLimit(limit));
}

export async function saveChatMessage(data: typeof chatMessages.$inferInsert) {
  const db = await requireDb();
  await db.insert(chatMessages).values(data);
}

// ─── Platform Stats ───────────────────────────────────────────────────────────
export async function getPlatformStats() {
  const db = await requireDb();
  const [tc] = await db.select({ cnt: count() }).from(tenants);
  const [uc] = await db.select({ cnt: count() }).from(users);
  const [txc] = await db.select({ cnt: count() }).from(transactions);
  const [ac] = await db.select({ cnt: count() }).from(amlAlerts);
  return {
    source: "sql_prototype" as const,
    asOf: Date.now(),
    tenantCount: Number(tc?.cnt ?? 0),
    userCount: Number(uc?.cnt ?? 0),
    txCount: Number(txc?.cnt ?? 0),
    alertCount: Number(ac?.cnt ?? 0),
  };
}

// ─── Customers ────────────────────────────────────────────────────────────────
export async function getCustomers(tenantId: number, limit = 50, offset = 0) {
  const db = await requireDb();
  return db
    .select()
    .from(customers)
    .where(eq(customers.tenantId, tenantId))
    .orderBy(desc(customers.createdAt))
    .limit(boundedLimit(limit))
    .offset(boundedOffset(offset));
}

export async function getCustomerById(id: number, tenantId?: number) {
  const db = await requireDb();
  const result = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.id, id),
        tenantId === undefined ? undefined : eq(customers.tenantId, tenantId)
      )
    )
    .limit(1);
  return result[0];
}

export async function getCustomerStats(tenantId: number) {
  const db = await requireDb();
  const [total] = await db
    .select({ cnt: count() })
    .from(customers)
    .where(eq(customers.tenantId, tenantId));
  const [active] = await db
    .select({ cnt: count() })
    .from(customers)
    .where(and(eq(customers.tenantId, tenantId), eq(customers.isActive, true)));
  const [hnw] = await db
    .select({ cnt: count() })
    .from(customers)
    .where(
      and(
        eq(customers.tenantId, tenantId),
        eq(customers.segment, "high_net_worth")
      )
    );
  const [smeCount] = await db
    .select({ cnt: count() })
    .from(customers)
    .where(and(eq(customers.tenantId, tenantId), eq(customers.segment, "sme")));
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const [newMonth] = await db
    .select({ cnt: count() })
    .from(customers)
    .where(
      and(
        eq(customers.tenantId, tenantId),
        sql`${customers.createdAt} >= ${monthStart}`
      )
    );
  return {
    total: Number(total?.cnt ?? 0),
    active: Number(active?.cnt ?? 0),
    highNetWorth: Number(hnw?.cnt ?? 0),
    sme: Number(smeCount?.cnt ?? 0),
    newThisMonth: Number(newMonth?.cnt ?? 0),
  };
}

// ─── Channel Sessions ─────────────────────────────────────────────────────────
export async function getChannelSessions(tenantId: number, limit = 50) {
  const db = await requireDb();
  return db
    .select()
    .from(channelSessions)
    .where(eq(channelSessions.tenantId, tenantId))
    .orderBy(desc(channelSessions.startedAt))
    .limit(boundedLimit(limit));
}

export async function getChannelStats(tenantId: number) {
  const db = await requireDb();
  const rows = await db
    .select({ channel: channelSessions.channel, cnt: count() })
    .from(channelSessions)
    .where(eq(channelSessions.tenantId, tenantId))
    .groupBy(channelSessions.channel);
  const stats: Record<string, number> = {};
  let total = 0;
  rows.forEach(r => {
    stats[r.channel ?? "unknown"] = Number(r.cnt);
    total += Number(r.cnt);
  });
  const [avgRow] = await db
    .select({ avg: sql<number>`AVG(${channelSessions.duration})` })
    .from(channelSessions)
    .where(eq(channelSessions.tenantId, tenantId));
  return {
    totalSessions: total,
    mobile: stats["mobile_app"] ?? 0,
    web: stats["web_banking"] ?? 0,
    ussd: stats["ussd"] ?? 0,
    branch: stats["branch"] ?? 0,
    avgDuration: Math.round(Number(avgRow?.avg ?? 0)),
  };
}

// ─── Agent Events ─────────────────────────────────────────────────────────────
export async function getAgentEvents(
  tenantId: number,
  agentName?: string,
  limit = 50
) {
  const db = await requireDb();
  const conditions = [eq(agentEvents.tenantId, tenantId)];
  if (agentName) conditions.push(eq(agentEvents.agentName, agentName));
  return db
    .select()
    .from(agentEvents)
    .where(and(...conditions))
    .orderBy(desc(agentEvents.createdAt))
    .limit(boundedLimit(limit));
}

export async function getAgentEventStats(tenantId: number) {
  const db = await requireDb();
  return db
    .select({
      agentName: agentEvents.agentName,
      cnt: count(),
      successCnt: sql<number>`SUM(CASE WHEN ${agentEvents.status} = 'success' THEN 1 ELSE 0 END)`,
      avgLatency: sql<number>`AVG(${agentEvents.processingTimeMs})`,
    })
    .from(agentEvents)
    .where(eq(agentEvents.tenantId, tenantId))
    .groupBy(agentEvents.agentName);
}

// ─── Data Sources ─────────────────────────────────────────────────────────────
export async function getDataSources(tenantId: number) {
  const db = await requireDb();
  return db
    .select()
    .from(dataSources)
    .where(eq(dataSources.tenantId, tenantId))
    .orderBy(desc(dataSources.createdAt))
    .limit(100);
}

// ─── Tenant Transaction Stats ─────────────────────────────────────────────────
export async function getTenantTransactionStats(tenantId: number) {
  const db = await requireDb();
  const [total] = await db
    .select({ cnt: count() })
    .from(transactions)
    .where(eq(transactions.tenantId, tenantId));
  const now = new Date();
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const [todayCount] = await db
    .select({ cnt: count() })
    .from(transactions)
    .where(
      and(
        eq(transactions.tenantId, tenantId),
        sql`${transactions.createdAt} >= ${today}`
      )
    );
  const [flagged] = await db
    .select({ cnt: count() })
    .from(transactions)
    .where(
      and(
        eq(transactions.tenantId, tenantId),
        sql`${transactions.fraudStatus} != 'clean'`
      )
    );
  const [volRow] = await db
    .select({ vol: sql<string>`SUM(${transactions.amount})` })
    .from(transactions)
    .where(
      and(
        eq(transactions.tenantId, tenantId),
        eq(transactions.status, "success")
      )
    );
  const [successRow] = await db
    .select({ cnt: count() })
    .from(transactions)
    .where(
      and(
        eq(transactions.tenantId, tenantId),
        eq(transactions.status, "success")
      )
    );
  const totalCount = Number(total?.cnt ?? 0);
  const successCount = Number(successRow?.cnt ?? 0);
  return {
    total: totalCount,
    today: Number(todayCount?.cnt ?? 0),
    flagged: Number(flagged?.cnt ?? 0),
    totalVolume: volRow?.vol ?? "0",
    successRate:
      totalCount > 0 ? Math.round((successCount / totalCount) * 100) : 0,
  };
}

// Bounded metadata-only decision evidence lookup. Raw model inputs/outputs stay server-side.
export async function getAiDecisions(
  tenantId?: number,
  limit = 50,
  offset = 0,
  decisionId?: string,
  query?: string
) {
  const db = await requireDb();
  const text = query?.trim().slice(0, 100);
  return db
    .select()
    .from(aiDecisionAudits)
    .where(
      and(
        tenantId === undefined
          ? undefined
          : eq(aiDecisionAudits.tenantId, tenantId),
        decisionId === undefined
          ? undefined
          : eq(aiDecisionAudits.decisionId, decisionId),
        text
          ? sql`(LOCATE(${text}, ${aiDecisionAudits.decisionId}) > 0 OR LOCATE(${text}, ${aiDecisionAudits.correlationId}) > 0 OR LOCATE(${text}, ${aiDecisionAudits.requestType}) > 0 OR LOCATE(${text}, ${aiDecisionAudits.decisionStatus}) > 0)`
          : undefined
      )
    )
    .orderBy(desc(aiDecisionAudits.createdAt), desc(aiDecisionAudits.id))
    .limit(boundedLimit(limit))
    .offset(boundedOffset(offset));
}

export async function getFraudStats(tenantId?: number) {
  const db = await requireDb();
  const now = new Date();
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const [row] = await db
    .select({
      total: count(),
      scanned: sql<number>`SUM(CASE WHEN ${transactions.agentProcessed} = TRUE THEN 1 ELSE 0 END)`,
      flaggedToday: sql<number>`SUM(CASE WHEN ${transactions.fraudStatus} != 'clean' AND ${transactions.createdAt} >= ${today} THEN 1 ELSE 0 END)`,
      confirmed: sql<number>`SUM(CASE WHEN ${transactions.fraudStatus} = 'confirmed_fraud' THEN 1 ELSE 0 END)`,
      average: sql<string>`AVG(${transactions.riskScore})`,
      flaggedValue: sql<string>`SUM(CASE WHEN ${transactions.fraudStatus} != 'clean' THEN ${transactions.amount} ELSE 0 END)`,
    })
    .from(transactions)
    .where(
      tenantId === undefined ? undefined : eq(transactions.tenantId, tenantId)
    );
  return {
    totalRecords: Number(row?.total ?? 0),
    totalScanned: Number(row?.scanned ?? 0),
    flaggedToday: Number(row?.flaggedToday ?? 0),
    confirmedFraud: Number(row?.confirmed ?? 0),
    avgRiskScore: row?.average == null ? null : Number(row.average),
    totalValueAtRisk: row?.flaggedValue ?? "0",
    falsePositiveRate: null,
    source: "sql_prototype" as const,
    coverage: "Stored synthetic records only; no live fraud scanning.",
    asOf: Date.now(),
  };
}

export async function getBillingSummary() {
  const db = await requireDb();
  const rows = await db
    .select({
      status: billingRecords.status,
      currency: billingRecords.currency,
      count: count(),
      amount: sql<string>`SUM(${billingRecords.amount})`,
    })
    .from(billingRecords)
    .groupBy(billingRecords.status, billingRecords.currency);
  return {
    records: rows.map(r => ({ ...r, count: Number(r.count) })),
    source: "legacy_sql_prototype" as const,
    coverage:
      "Stored prototype billing records, not collected revenue; no live collection integration.",
    mrr: null,
    arr: null,
    growth: null,
    churnRate: null,
    avgRevenuePerTenant: null,
    activeSubscriptions: null,
    overdueCount: rows
      .filter(r => r.status === "overdue")
      .reduce((n, r) => n + Number(r.count), 0),
  };
}

export async function getDataSourceById(id: number, tenantId: number) {
  const db = await requireDb();
  const [source] = await db
    .select()
    .from(dataSources)
    .where(and(eq(dataSources.id, id), eq(dataSources.tenantId, tenantId)))
    .limit(1);
  return source;
}

export async function clearChatHistory(userId: number) {
  const db = await requireDb();
  await db.delete(chatMessages).where(eq(chatMessages.userId, userId));
}
