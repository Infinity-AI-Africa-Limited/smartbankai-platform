import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { users, tenants, type User } from "../drizzle/schema";
import * as db from "./db";

const at = new Date("2026-12-01T00:00:00Z");
function user(
  id: number,
  role: User["role"],
  tenantId: number | null = null
): User {
  return {
    id,
    role,
    tenantId,
    isActive: true,
    openId: `synthetic-${id}`,
    name: "Synthetic actor",
    email: null,
    loginMethod: "test",
    createdAt: at,
    updatedAt: at,
    lastSignedIn: at,
  };
}
function tenant(id = 4) {
  return {
    id,
    name: "Synthetic tenant",
    slug: `synthetic-${id}`,
    status: "active",
    updatedAt: at,
    createdAt: at,
    subscriptionTier: "starter",
  };
}

/** Synthetic transactional SQL contract double: implements only the exercised Drizzle operations. */
function syntheticSql(initial: Record<string, any[]>) {
  let state = structuredClone(initial);
  const operations: Array<{
    action: string;
    table: string;
    query?: string;
    params?: unknown[];
    values?: unknown;
    limit?: number;
    offset?: number;
  }> = [];
  let failAudit = false;
  const dialect = new MySqlDialect();
  function handle(tables: Record<string, any[]>) {
    return {
      select() {
        let name = "";
        let condition: SQL | undefined;
        let max = 10000;
        let skip = 0;
        const query = {
          from(table: any) {
            name = getTableName(table);
            return query;
          },
          where(value: SQL | undefined) {
            condition = value;
            return query;
          },
          orderBy() {
            return query;
          },
          limit(value: number) {
            max = value;
            return query;
          },
          offset(value: number) {
            skip = value;
            return query;
          },
          groupBy() {
            return query;
          },
          for() {
            operations.push({ action: "lock", table: name });
            return query;
          },
          then(
            resolve: (value: any[]) => unknown,
            reject?: (reason: unknown) => unknown
          ) {
            try {
              const compiled = condition
                ? dialect.sqlToQuery(condition)
                : { sql: "", params: [] };
              operations.push({
                action: "select",
                table: name,
                query: compiled.sql,
                params: compiled.params,
                limit: max,
                offset: skip,
              });
              const comparisons = [
                ...compiled.sql.matchAll(/`\w+`\.`(\w+)` = \?/g),
              ];
              const rows = (tables[name] ?? []).filter(row => {
                const matches = comparisons.map(
                  (m, index) => row[m[1]] === compiled.params[index]
                );
                return (
                  !matches.length ||
                  (compiled.sql.includes(" or ")
                    ? matches.some(Boolean)
                    : matches.every(Boolean))
                );
              });
              return Promise.resolve(
                rows.slice(skip, skip + max).map(row => ({ ...row }))
              ).then(resolve, reject);
            } catch (error) {
              return Promise.reject(error).then(resolve, reject);
            }
          },
        };
        return query;
      },
      insert(table: any) {
        const name = getTableName(table);
        return {
          async values(value: any) {
            operations.push({ action: "insert", table: name, values: value });
            if (name === "audit_logs" && failAudit)
              throw new Error("Synthetic audit insert failed");
            const values = Array.isArray(value) ? value : [value];
            const rows = (tables[name] ??= []);
            for (const row of values) {
              if (name === "tenants" && rows.some(t => t.slug === row.slug))
                throw new Error("Synthetic unique slug conflict");
              rows.push({
                createdAt: at,
                updatedAt: at,
                ...row,
                id: row.id ?? Math.max(0, ...rows.map(v => v.id)) + 1,
              });
            }
          },
        };
      },
      update(table: any) {
        const name = getTableName(table);
        return {
          set(value: any) {
            return {
              async where(condition: SQL) {
                const compiled = dialect.sqlToQuery(condition);
                operations.push({
                  action: "update",
                  table: name,
                  query: compiled.sql,
                  params: compiled.params,
                  values: value,
                });
                const key = /`\w+`\.`(\w+)` = \?/.exec(compiled.sql)![1];
                for (const row of tables[name] ?? [])
                  if (row[key] === compiled.params[0])
                    Object.assign(row, value);
              },
            };
          },
        };
      },
    };
  }
  const sql = {
    ...handle(state),
    async transaction(fn: (tx: unknown) => Promise<unknown>) {
      const candidate = structuredClone(state);
      const result = await fn(handle(candidate));
      state = candidate;
      return result;
    },
  };
  return {
    sql: sql as unknown as NonNullable<Awaited<ReturnType<typeof db.getDb>>>,
    state: () => state,
    operations,
    failAudit: () => {
      failAudit = true;
    },
  };
}
let fixture: ReturnType<typeof syntheticSql>;
const owner = user(1, "platform_owner");
const membership = {
  userId: 3,
  role: "analyst" as const,
  tenantId: 4,
  isActive: true,
  reason: "Synthetic membership change",
};
beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  fixture = syntheticSql({
    users: [owner, user(2, "admin"), user(3, "user", 4)],
    tenants: [tenant()],
    tenant_agents: [],
    audit_logs: [],
  });
  db.setDbForTesting(fixture.sql);
});
afterEach(() => {
  db.setDbForTesting(null);
  vi.unstubAllEnvs();
});

describe("transactional tenant provisioning and lifecycle", () => {
  it("creates tenant, all eight disabled agents and scoped audit atomically", async () => {
    const result = await db.createTenant(
      { name: "Synthetic new bank", slug: "synthetic-new" },
      owner
    );
    expect(result.status).toBe("trial");
    const state = fixture.state();
    expect(state.tenant_agents).toHaveLength(8);
    expect(
      state.tenant_agents.every(
        row => row.tenantId === result.id && row.isEnabled === false
      )
    ).toBe(true);
    expect(state.audit_logs).toHaveLength(1);
    expect(state.audit_logs[0]).toMatchObject({
      tenantId: result.id,
      userId: 1,
      action: "CREATE_TENANT",
    });
    expect(
      fixture.operations.find(
        op => op.action === "lock" && op.table === "users"
      )
    ).toBeTruthy();
  });
  it("rolls back tenant and agents if audit insert fails", async () => {
    fixture.failAudit();
    await expect(
      db.createTenant(
        { name: "Synthetic new bank", slug: "synthetic-new" },
        owner
      )
    ).rejects.toThrow("Synthetic audit insert failed");
    expect(fixture.state().tenants).toHaveLength(1);
    expect(fixture.state().tenant_agents).toHaveLength(0);
  });
  it("rejects a repeated unique slug without creating duplicate agents or audit", async () => {
    await expect(
      db.createTenant(
        { name: "Synthetic duplicate", slug: "synthetic-4" },
        owner
      )
    ).rejects.toThrow("unique slug conflict");
    expect(fixture.state().tenant_agents).toHaveLength(0);
    expect(fixture.state().audit_logs).toHaveLength(0);
  });
  it("updates only supported lifecycle fields, records a redacted reason and advances timestamp version", async () => {
    const result = await db.updateTenant(
      4,
      { status: "suspended", apiBaseUrl: "UNSAFE" } as any,
      owner,
      "Synthetic reason 01234567890 private@example.invalid",
      at.getTime()
    );
    expect(result.status).toBe("suspended");
    expect(result.updatedAt.getTime()).toBeGreaterThan(at.getTime());
    expect(result).not.toHaveProperty("apiBaseUrl");
    const audit = fixture.state().audit_logs[0];
    expect(audit).toMatchObject({ tenantId: 4, action: "UPDATE_TENANT" });
    expect(JSON.stringify(audit.details)).not.toContain("01234567890");
    expect(JSON.stringify(audit.details)).not.toContain(
      "private@example.invalid"
    );
  });
  it("rolls back lifecycle changes when audit fails", async () => {
    fixture.failAudit();
    await expect(
      db.updateTenant(4, { status: "suspended" }, owner, "Synthetic reason")
    ).rejects.toThrow();
    expect(fixture.state().tenants[0].status).toBe("active");
  });
  it("rejects stale or nonexistent tenant updates without writes", async () => {
    await expect(
      db.updateTenant(4, { status: "suspended" }, owner, "Synthetic reason", 1)
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      db.updateTenant(99, { status: "suspended" }, owner, "Synthetic reason")
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fixture.operations.some(op => op.action === "update")).toBe(false);
  });
});

describe("atomic role, membership and activation management", () => {
  it("updates all membership fields and audit under ordered owner/target/tenant locks", async () => {
    const result = await db.updateUserMembership(owner, membership);
    expect(result).toMatchObject({
      id: 3,
      role: "analyst",
      tenantId: 4,
      isActive: true,
    });
    expect(fixture.state().audit_logs).toHaveLength(1);
    expect(fixture.state().audit_logs[0]).toMatchObject({
      tenantId: 4,
      userId: 1,
      resourceId: "3",
      action: "UPDATE_USER_MEMBERSHIP",
    });
    expect(
      fixture.operations.filter(op => op.action === "lock").map(op => op.table)
    ).toEqual(["users", "users", "tenants"]);
  });
  it("rolls back all membership fields on audit failure", async () => {
    fixture.failAudit();
    await expect(db.updateUserMembership(owner, membership)).rejects.toThrow(
      "Synthetic audit insert failed"
    );
    expect(fixture.state().users.find(u => u.id === 3).role).toBe("user");
    expect(fixture.state().audit_logs).toHaveLength(0);
  });
  it("blocks self-deactivation and self-demotion regardless of second owner", async () => {
    for (const patch of [
      { role: "user" as const, isActive: true },
      { role: "platform_owner" as const, isActive: false },
    ]) {
      await expect(
        db.updateUserMembership(owner, {
          ...membership,
          userId: 1,
          tenantId: null,
          ...patch,
        })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(fixture.operations.some(op => op.action === "update")).toBe(false);
  });
  it("rechecks owner activity inside the transaction instead of trusting a stale context", async () => {
    fixture.state().users[0].isActive = false;
    await expect(
      db.updateUserMembership(owner, membership)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fixture.state().audit_logs).toHaveLength(0);
  });
  it("requires staff membership and existing active/trial tenants", async () => {
    await expect(
      db.updateUserMembership(owner, { ...membership, tenantId: null })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      db.updateUserMembership(owner, { ...membership, tenantId: 99 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    fixture.state().tenants[0].status = "suspended";
    await expect(
      db.updateUserMembership(owner, membership)
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rejects owner tenant membership and stale user versions", async () => {
    await expect(
      db.updateUserMembership(owner, { ...membership, role: "platform_owner" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      db.updateUserMembership(owner, { ...membership, expectedUpdatedAt: 1 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("retains membership when legacy updateRole is used and refuses incomplete promotion", async () => {
    await db.updateUserMembership(owner, {
      userId: 3,
      role: "analyst",
      reason: "Synthetic promotion",
    });
    expect(fixture.state().users.find(u => u.id === 3)).toMatchObject({
      role: "analyst",
      tenantId: 4,
    });
    await expect(
      db.updateUserMembership(owner, {
        userId: 2,
        role: "tenant_admin",
        reason: "Synthetic promotion",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("authentication does not undo audited administration", () => {
  it("never promotes an existing user or resets activation/membership during OAuth refresh", async () => {
    let insertValues: any;
    let duplicateValues: any;
    db.setDbForTesting({
      insert: () => ({
        values: (value: any) => {
          insertValues = value;
          return {
            onDuplicateKeyUpdate: async ({ set }: any) => {
              duplicateValues = set;
            },
          };
        },
      }),
    } as any);
    await db.upsertUser({
      openId: "synthetic",
      role: "platform_owner",
      tenantId: 99,
      isActive: true,
      lastSignedIn: at,
    });
    expect(insertValues.role).toBe("platform_owner");
    expect(duplicateValues).not.toHaveProperty("role");
    expect(duplicateValues).not.toHaveProperty("tenantId");
    expect(duplicateValues).not.toHaveProperty("isActive");
    // Preserve administration version while routine lastSignedIn updates occur.
    expect(duplicateValues.updatedAt).toBeDefined();
    expect(new MySqlDialect().sqlToQuery(duplicateValues.updatedAt).sql).toBe(
      "`users`.`updatedAt`"
    );
  });
});

describe("SQL source honesty and bounded queries", () => {
  it("fails missing SQL instead of returning fake empty rows or zero counts", async () => {
    db.setDbForTesting(null);
    for (const operation of [
      () => db.getAllTenants(),
      () => db.getAllUsers(),
      () => db.getTransactions(),
      () => db.getTenantStats(),
      () => db.getPlatformStats(),
      () => db.getCustomerStats(4),
      () => db.getFraudStats(4),
      () => db.getBillingSummary(),
      () => db.getDataSources(4),
      () => db.createAuditLog({ action: "TEST" }),
    ]) {
      await expect(operation()).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      });
    }
  });
  it("binds decision/customer/connector queries in SQL and bounds legacy records", async () => {
    await db.getCustomerById(99, 4);
    await db.getDataSourceById(99, 4);
    await db.getAiDecisions(4, 999999, 999999, "synthetic-decision");
    await db.getTransactions(4, 999999, 99);
    await db.getLatestAgentMetrics(4);
    for (const op of fixture.operations.filter(op => op.action === "select")) {
      expect(op.query).toContain("`tenantId` = ?");
      expect(op.params).toContain(4);
    }
    expect(
      fixture.operations.find(op => op.table === "transactions")?.params
    ).toEqual([4, 99]);
    expect(
      fixture.operations.find(op => op.table === "transactions")?.limit
    ).toBe(100);
    const decisions = fixture.operations.find(
      op => op.table === "ai_decision_audits"
    );
    expect(decisions?.limit).toBe(100);
    expect(decisions?.offset).toBe(10000);
  });
});
