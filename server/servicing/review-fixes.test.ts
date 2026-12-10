import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { TrpcContext } from "../_core/context";
import {
  notificationListSchema,
  notificationReadSchema,
  requestCreateSchema,
  requestUpdateSchema,
  safeServiceText,
} from "../../shared/servicing";
import { supportDraft } from "../../shared/customer-services";
import type { Actor } from "./domain";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.getDb }));
import { authorizeTenant, command, locked, type Reader } from "./repository";
import {
  getDirectory,
  initializeDirectory,
  saveBeneficiaryDraft,
} from "./directory";
import {
  getContext,
  getSettings,
  listAudit,
  listNotifications,
  markNotificationRead,
  saveSettings,
} from "./settings";
import { getRequest, listRequests } from "./requests";
import { servicingRouter } from "./router";

const manager: Actor = {
  id: 12,
  role: "tenant_admin",
  tenantId: 7,
  isActive: true,
  name: "Synthetic manager",
};
const owner: Actor = {
  id: 101,
  role: "platform_owner",
  tenantId: null,
  isActive: true,
  name: "Synthetic owner",
};
const key = "00000000-0000-4000-8000-000000000001";
const requestId = "00000000-0000-4000-8000-000000000002";
const settingsInput = {
  expectedVersion: 0,
  reviewThreshold: 50,
  escalationThreshold: 80,
  inAppEnabled: true,
  reason: "Synthetic settings update",
  idempotencyKey: key,
};
const support = {
  id: requestId,
  reference: "SR-SYNTHETIC",
  tenantId: 7,
  customerUserId: 12,
  kind: "support",
  subject: "Synthetic support",
  description: "Synthetic support text",
  status: "open",
  assignedToUserId: null,
  version: 1,
  createdAt: 1,
  updatedAt: 1,
  linkedCaseId: null,
  sampleEntryId: null,
  artifact: null,
};
type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** TEST ONLY: bounded synthetic fixture selector plus transaction snapshots.
 * It evaluates only the predicates used in these regressions, records the real
 * compiled Drizzle predicates, and is NOT a SQL engine or lock/isolation proof. */
function fixture(actor: Actor = manager, status = "trial") {
  let tables: Tables = {
    users: [{ ...actor }],
    tenants: [{ id: 7, name: "Synthetic tenant", status }],
    servicing_requests: [{ ...support }],
    servicing_events: [],
    servicing_commands: [],
    servicing_scope_locks: [],
    servicing_settings: [],
    servicing_notifications: [],
    servicing_directories: [],
    servicing_beneficiary_drafts: [],
  };
  const trace: Array<{
    table: string;
    sql: string;
    params: unknown[];
    lock: boolean;
    ordered: boolean;
  }> = [];
  const writes: string[] = [];
  const dialect = new MySqlDialect();
  function matches(row: Row, table: string, predicate?: SQL): boolean {
    if (!predicate) return true;
    const compiled = dialect.sqlToQuery(predicate);
    const text = compiled.sql;
    if (table === "users" && text.includes(" or "))
      return row.role === "platform_owner" || row.role === "admin";
    // Parameter position comes from the actual SQL, not a copied input filter.
    for (const match of text.matchAll(/`(\w+)`\.`(\w+)` = \?/g)) {
      if (match[1] !== table) continue;
      const index = (text.slice(0, match.index).match(/\?/g) ?? []).length;
      if (row[match[2]] !== compiled.params[index]) return false;
    }
    if (
      text.includes("`servicing_notifications`.`readAt` is null") &&
      row.readAt !== null
    )
      return false;
    if (
      table === "servicing_notifications" &&
      text.includes("EXISTS (SELECT 1")
    ) {
      const customerIndex = text.indexOf(
        "`servicing_requests`.`customerUserId` = ?"
      );
      const index = (text.slice(0, customerIndex).match(/\?/g) ?? []).length;
      if (
        !tables.servicing_requests.some(
          request =>
            request.id === row.requestId &&
            request.tenantId === row.tenantId &&
            request.customerUserId === compiled.params[index] &&
            request.kind === "support"
        )
      )
        return false;
    }
    return true;
  }
  const db = {
    select(fields?: Record<string, unknown>) {
      let table = "";
      let predicate: SQL | undefined;
      let max = Infinity;
      let offset = 0;
      let lock = false;
      let ordered = false;
      const query = {
        from(value: Parameters<typeof getTableName>[0]) {
          table = getTableName(value);
          return query;
        },
        where(value?: SQL) {
          predicate = value;
          return query;
        },
        limit(value: number) {
          max = value;
          return query;
        },
        offset(value: number) {
          offset = value;
          return query;
        },
        orderBy() {
          ordered = true;
          return query;
        },
        for() {
          lock = true;
          return query;
        },
        then(
          resolve: (value: Row[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) {
          const compiled = predicate
            ? dialect.sqlToQuery(predicate)
            : { sql: "", params: [] };
          trace.push({
            table,
            sql: compiled.sql,
            params: compiled.params,
            lock,
            ordered,
          });
          let rows = (tables[table] ?? []).filter(row =>
            matches(row, table, predicate)
          );
          if (fields && ("total" in fields || "unreadCount" in fields))
            rows = [
              { ["total" in fields ? "total" : "unreadCount"]: rows.length },
            ];
          else {
            rows = rows.slice(offset, offset + max);
            if (fields)
              rows = rows.map(row =>
                Object.fromEntries(
                  Object.entries(fields).map(([key, column]) => [
                    key,
                    row[(column as { name: string }).name],
                  ])
                )
              );
          }
          return Promise.resolve(structuredClone(rows)).then(resolve, reject);
        },
      };
      return query;
    },
    insert(value: Parameters<typeof getTableName>[0]) {
      const table = getTableName(value);
      return {
        values(row: Row) {
          const write = () => {
            writes.push(table);
            (tables[table] ??= []).push(structuredClone(row));
          };
          return {
            onDuplicateKeyUpdate() {
              if (!tables[table]?.length) write();
              return Promise.resolve();
            },
            then(
              resolve: (value: void) => unknown,
              reject?: (reason: unknown) => unknown
            ) {
              write();
              return Promise.resolve().then(resolve, reject);
            },
          };
        },
      };
    },
    update(value: Parameters<typeof getTableName>[0]) {
      const table = getTableName(value);
      return {
        set(patch: Row) {
          return {
            where(predicate: SQL) {
              writes.push(table);
              for (const row of tables[table] ?? [])
                if (matches(row, table, predicate)) Object.assign(row, patch);
              return Promise.resolve();
            },
          };
        },
      };
    },
    async transaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
      const before = structuredClone(tables);
      try {
        return await work(db);
      } catch (error) {
        tables = before;
        throw error;
      }
    },
  };
  mocks.getDb.mockResolvedValue(db);
  return {
    db: db as unknown as Reader,
    trace,
    writes,
    rows: (table: string) => tables[table],
    setRows: (table: string, rows: Row[]) => {
      tables[table] = rows;
    },
    suspend: () => {
      tables.tenants[0].status = "suspended";
    },
    restore: () => {
      tables.tenants[0].status = "active";
    },
  };
}
function caller(actor: Actor) {
  return servicingRouter.createCaller({
    user: {
      ...actor,
      openId: "synthetic",
      email: null,
      loginMethod: "test",
      createdAt: new Date(0),
      updatedAt: new Date(0),
      lastSignedIn: new Date(0),
    },
    req: { headers: {} },
    res: {},
  } as TrpcContext);
}
beforeEach(() => {
  mocks.getDb.mockReset();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SMARTBANK_EXPERIENCE_MODE", "sandbox");
});
afterEach(() => vi.unstubAllEnvs());

describe("tenant lifecycle review regressions (synthetic fixtures, no SQL)", () => {
  it.each(["active", "trial"])(
    "allows non-owner reads for %s tenants",
    async status => {
      fixture(manager, status);
      await expect(getSettings(manager)).resolves.toMatchObject({ version: 0 });
      await expect(getDirectory(manager)).resolves.toMatchObject({
        initialized: false,
      });
      await expect(
        listRequests(manager, { limit: 25, offset: 0 })
      ).resolves.toMatchObject({ total: 1 });
    }
  );
  it.each(["suspended", "inactive"])(
    "rejects all non-owner servicing read paths for %s tenants before record reads",
    async status => {
      const test = fixture(manager, status);
      const reads = [
        () => getContext(manager),
        () => getSettings(manager),
        () => getDirectory(manager),
        () => listAudit(manager, { limit: 25, offset: 0 }),
        () => listNotifications(manager),
        () => listNotifications(manager, { audience: "customer" }),
        () => listRequests(manager, { limit: 25, offset: 0 }),
        () => getRequest(manager, requestId),
        () => getRequest(manager, requestId, true),
      ];
      for (const read of reads)
        await expect(read()).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(test.trace.every(query => query.table === "tenants")).toBe(true);
    }
  );
  it("denies new writes and identical-key replay after suspension, then retains original replay after restore", async () => {
    const test = fixture();
    const first = await saveSettings(manager, settingsInput);
    expect(first.version).toBe(1);
    const events = test.rows("servicing_events").length;
    test.suspend();
    test.trace.length = 0;
    await expect(saveSettings(manager, settingsInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      saveSettings(manager, { ...settingsInput, idempotencyKey: requestId })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(initializeDirectory(manager)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      saveBeneficiaryDraft(manager, {
        name: "Sample Person",
        bank: "Sample Bank",
        accountSuffix: "1234",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(test.trace.some(query => query.table === "servicing_commands")).toBe(
      false
    );
    expect(test.rows("servicing_events")).toHaveLength(events);
    expect(test.rows("servicing_commands")).toHaveLength(1);
    test.restore();
    await expect(saveSettings(manager, settingsInput)).resolves.toEqual(first);
    expect(test.rows("servicing_events")).toHaveLength(events);
  });
  it("locks sorted owner rows then actor then tenant then servicing scope before commands", async () => {
    const test = fixture(owner, "suspended");
    test.setRows("users", [{ ...owner }, { ...owner, id: 102, role: "admin" }]);
    await command(
      owner,
      7,
      "settings.save",
      { idempotencyKey: key },
      "settings",
      async () => ({
        kind: "settings",
        value: {
          ...settingsInput,
          version: 1,
          updatedAt: 1,
          source: "sql_prototype",
        },
      })
    );
    const locks = test.trace.filter(query => query.lock);
    expect(locks.map(query => query.table)).toEqual([
      "users",
      "users",
      "tenants",
      "servicing_scope_locks",
      "servicing_commands",
    ]);
    expect(locks[0].ordered).toBe(true);
    expect(locks[0].params).toEqual(["platform_owner", "admin"]);
    expect(locks[1].params).toEqual([owner.id]);
    expect(locks[2].params).toEqual([7]);
  });
  it("preserves explicit owner lifecycle access while enforcing foreign/nonmember and sandbox-zero boundaries", async () => {
    const test = fixture(owner, "suspended");
    await expect(getSettings(owner, 7)).resolves.toMatchObject({ version: 0 });
    await expect(
      authorizeTenant(test.db, owner, undefined)
    ).resolves.toBeNull();
    await expect(locked(owner, 0, async () => "sample")).resolves.toBe(
      "sample"
    );
    await expect(authorizeTenant(test.db, manager, 8)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      authorizeTenant(test.db, manager, undefined)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(authorizeTenant(test.db, manager, 0)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      authorizeTenant(test.db, { ...owner, tenantId: 7 }, 0)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    vi.stubEnv("NODE_ENV", "production");
    await expect(authorizeTenant(test.db, owner, 0)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
  it("continues rejecting stale persisted principals before command-result reads", async () => {
    const test = fixture();
    await saveSettings(manager, settingsInput);
    test.setRows("users", [{ ...manager, isActive: false }]);
    test.trace.length = 0;
    await expect(saveSettings(manager, settingsInput)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(test.trace.some(query => query.table === "servicing_commands")).toBe(
      false
    );
  });
});

function inboxFixture(actor: Actor, tenantId: number) {
  const test = fixture(actor);
  const requests = [
    { ...support, id: "own-support", tenantId, customerUserId: actor.id },
    { ...support, id: "other-support", tenantId, customerUserId: 999 },
    {
      ...support,
      id: "own-review",
      tenantId,
      customerUserId: actor.id,
      kind: "fraud_review",
    },
    { ...support, id: "other-tenant", tenantId: 8, customerUserId: actor.id },
  ];
  test.setRows("servicing_requests", requests);
  test.setRows("servicing_notifications", [
    ...requests.map((request, i) => ({
      id: `notice-${i}`,
      tenantId: request.tenantId,
      recipientUserId: actor.id,
      requestId: request.id,
      title: `Generic notice ${i}`,
      body: "Internal SQL prototype",
      readAt: null,
      createdAt: i,
    })),
    {
      id: "settings",
      tenantId,
      recipientUserId: actor.id,
      requestId: null,
      title: "Settings saved",
      body: "Internal SQL prototype",
      readAt: null,
      createdAt: 5,
    },
    {
      id: "invoice",
      tenantId,
      recipientUserId: actor.id,
      requestId: null,
      title: "Invoice created",
      body: "Internal SQL prototype",
      readAt: null,
      createdAt: 6,
    },
    {
      id: "orphan",
      tenantId,
      recipientUserId: actor.id,
      requestId: "missing",
      title: "Missing record",
      body: "Internal SQL prototype",
      readAt: null,
      createdAt: 7,
    },
    {
      id: "wrong-recipient",
      tenantId,
      recipientUserId: 999,
      requestId: "own-support",
      title: "Other recipient",
      body: "Internal SQL prototype",
      readAt: null,
      createdAt: 8,
    },
  ]);
  return test;
}
describe("customer inbox audience review regressions", () => {
  it.each([owner, { ...owner, role: "admin" as const }, manager])(
    "keeps $role customer-preview list/count restricted to own banking support",
    async actor => {
      const tenantId = actor.tenantId ?? 0;
      const test = inboxFixture(actor, tenantId);
      const retail = await listNotifications(actor, { audience: "customer" });
      expect(retail.items.map(item => item.id)).toEqual(["notice-0"]);
      expect(retail.unreadCount).toBe(1);
      for (const query of test.trace.filter(
        query => query.table === "servicing_notifications"
      )) {
        expect(query.sql).toContain("EXISTS (SELECT 1");
        expect(query.sql).toContain(
          "`servicing_requests`.`tenantId` = `servicing_notifications`.`tenantId`"
        );
        expect(query.sql).toContain("`servicing_requests`.`kind` = 'support'");
        expect(query.params).toEqual([actor.id, tenantId, tenantId, actor.id]);
      }
      const legacy = await listNotifications(actor);
      expect(legacy.items).toHaveLength(actor.tenantId ? 6 : 7);
      expect(legacy.items.map(item => item.id)).toContain("settings");
      expect(legacy.items.map(item => item.id)).toContain("invoice");
      expect(legacy.items.map(item => item.id)).toContain("notice-2");
      expect(legacy.items.map(item => item.id)).not.toContain(
        "wrong-recipient"
      );
      expect((await listNotifications(actor, {})).items).toEqual(legacy.items);
    }
  );
  it("defaults an ordinary customer's inbox to owned support even without optional audience input", async () => {
    const actor: Actor = { ...manager, role: "user" };
    inboxFixture(actor, 7);
    expect((await listNotifications(actor)).items.map(item => item.id)).toEqual(
      ["notice-0"]
    );
  });
  it("forbids customer markRead of settings/invoice/review/other-customer/foreign/orphan/recipient notices and permits own support idempotently", async () => {
    const test = inboxFixture(owner, 0);
    for (const id of [
      "settings",
      "invoice",
      "notice-1",
      "notice-2",
      "notice-3",
      "orphan",
      "wrong-recipient",
    ])
      await expect(
        markNotificationRead(owner, id, { audience: "customer" })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(test.writes).toHaveLength(0);
    await expect(
      markNotificationRead(owner, "notice-0", { audience: "customer" })
    ).resolves.toEqual({ success: true });
    await expect(
      markNotificationRead(owner, "notice-0", { audience: "customer" })
    ).resolves.toEqual({ success: true });
    expect(test.rows("servicing_events")).toHaveLength(1);
    expect(
      (await listNotifications(owner, { audience: "customer" })).unreadCount
    ).toBe(0);
    await expect(markNotificationRead(owner, "settings")).resolves.toEqual({
      success: true,
    });
  });
  it("rechecks lifecycle for markRead after suspension", async () => {
    const test = inboxFixture(manager, 7);
    test.suspend();
    await expect(
      markNotificationRead(manager, "notice-0", { audience: "customer" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(test.writes).toHaveLength(0);
  });
  it("exports strict backward-compatible schemas and tRPC optional list input", async () => {
    expect(notificationListSchema.parse(undefined)).toBeUndefined();
    expect(notificationListSchema.parse({})).toEqual({});
    expect(notificationListSchema.parse({ audience: "customer" })).toEqual({
      audience: "customer",
    });
    expect(notificationReadSchema.parse({ id: key })).toEqual({ id: key });
    expect(
      notificationReadSchema.parse({ id: key, audience: "customer" })
    ).toEqual({ id: key, audience: "customer" });
    expect(
      notificationListSchema.safeParse({ audience: "staff" }).success
    ).toBe(false);
    expect(
      notificationListSchema.safeParse({ audience: "customer", tenantId: 8 })
        .success
    ).toBe(false);
    inboxFixture(owner, 0);
    const client = caller(owner);
    expect((await client.notifications.list()).items).toHaveLength(7);
    expect((await client.notifications.list(undefined)).items).toHaveLength(7);
    expect(
      (await client.notifications.list({ audience: "customer" })).items.map(
        item => item.id
      )
    ).toEqual(["notice-0"]);
  });
});

const disclosures = [
  "My PIN is 1234",
  "My OTP is 123456",
  "password hunter2",
  "My BVN is 123.456.789.01",
  "Card number 4111.1111.1111",
  "Card number 4111.1111.1111.1111",
  "PIN=1234",
  "Password: unsafe",
  "The passcode is 849201",
  "My api_key is abc123",
  "token: abcdefg1234567",
  "Bearer tokenvalue",
  "Please check secret: value for me.",
  "Please check api-key: secret for me.",
];
describe("bounded accidental-disclosure review regressions", () => {
  it.each(disclosures)(
    "rejects %s before request persistence or customer preparation",
    text => {
      expect(safeServiceText(1, 2000).safeParse(text).success).toBe(false);
      expect(
        requestCreateSchema.safeParse({
          kind: "support",
          subject: "Sample support",
          description: text,
          idempotencyKey: key,
        }).success
      ).toBe(false);
      expect(
        requestUpdateSchema.safeParse({
          id: requestId,
          expectedVersion: 1,
          action: "reply",
          message: text,
          idempotencyKey: key,
        }).success
      ).toBe(false);
      expect(() => supportDraft("Sample support", text)).toThrow();
    }
  );
  it.each([
    "Sample account •••• 1234 needs support",
    "Card ending 1111",
    "BVN ***.***.***.01",
    "My PIN is ****",
    "My password is [redacted]",
    "Token: masked",
    "The token is not working",
    "My token is required for signing",
    "The hardware token is unavailable",
    "Do not share PIN or password values",
    "Password reset did not complete",
    "Password security matters",
    "Please explain how tokens work",
    "My token keeps showing an error",
    "The token is a signing device, not a password",
    "PIN guidance and secret handling explanation",
    "The token is generated on my hardware device",
    "A token is something used for authentication",
    "My token is broken and needs replacement",
  ])("retains masked references and ordinary explanations: %s", text => {
    expect(safeServiceText(1, 2000).safeParse(text).success).toBe(true);
  });
  it("bounds scanning on oversized input and retains existing request audience contracts", () => {
    expect(
      safeServiceText(1, 2000).safeParse("1.".repeat(100000)).success
    ).toBe(false);
    expect(
      requestCreateSchema.safeParse({
        kind: "support",
        audience: "customer",
        subject: "Sample support",
        description: "Safe synthetic description",
        idempotencyKey: key,
      }).success
    ).toBe(true);
  });
});
