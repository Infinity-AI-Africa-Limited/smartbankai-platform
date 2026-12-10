/** Real SQL integration only: never substitutes a memory store or silently skips.
 * Creates uniquely labelled synthetic fixtures and cleans only those records.
 * Optional private E2E fixture export is outside the repository, mode0600.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync, readFileSync, unlinkSync, chmodSync } from "node:fs";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import * as schema from "../drizzle/schema";
import type { User } from "../drizzle/schema";
import type { TrpcContext } from "../server/_core/context";

if (!process.env.DATABASE_URL) throw new Error("SQL integration blocked: DATABASE_URL is required.");
const db = await getDb();
if (!db) throw new Error("SQL integration blocked: SQL connection is unavailable.");
async function cleanupFixtures(tenantIds: number[], userIds: number[]) {
  const rows = await db!.execute(sql`SELECT TABLE_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND COLUMN_NAME='tenantId'`);
  for (const row of rows[0] as unknown as Array<{ TABLE_NAME: string }>) {
    const table = row.TABLE_NAME;
    if (!/^(servicing_|banking_)/.test(table)) continue;
    if (!/^[a-z_]+$/.test(table)) throw new Error("Unexpected fixture cleanup table name");
    await db!.execute(sql.raw(`DELETE FROM \`${table}\` WHERE tenantId IN (${tenantIds.join(",")})`));
  }
  await db!.delete(schema.servicingScopeLocks).where(inArray(schema.servicingScopeLocks.scopeKey, tenantIds.map(id => `servicing:${id}`)));
  for (const tenantId of tenantIds) {
    const keys = userIds.map(userId => `${tenantId}:${userId}`);
    if (keys.length) {
      await db!.delete(schema.bankingCommands).where(inArray(schema.bankingCommands.scopeKey, keys));
      await db!.delete(schema.bankingScopeLocks).where(inArray(schema.bankingScopeLocks.scopeKey, keys));
    }
  }
  if (userIds.length) await db!.delete(schema.chatMessages).where(inArray(schema.chatMessages.userId, userIds));
  await db!.delete(schema.auditLogs).where(inArray(schema.auditLogs.tenantId, tenantIds));
  await db!.delete(schema.tenantAgents).where(inArray(schema.tenantAgents.tenantId, tenantIds));
  if (userIds.length) await db!.delete(schema.users).where(inArray(schema.users.id, userIds));
  await db!.delete(schema.tenants).where(inArray(schema.tenants.id, tenantIds));
}
const phase = process.argv[2] ?? "verify";
if (phase === "cleanup-browser" || phase === "refresh-browser") {
  const output = process.env.SMARTBANK_COMPLETION_FIXTURE_FILE;
  if (!output?.startsWith("/tmp/")) throw new Error("Explicit private /tmp fixture file required.");
  const fixture = JSON.parse(readFileSync(output, "utf8"));
  if (!/^completion-e2e-[a-f0-9]{16}$/.test(fixture.prefix) ||
      !Array.isArray(fixture.createdTenants) || fixture.createdTenants.length !== 2 ||
      !Array.isArray(fixture.createdUsers) || fixture.createdUsers.length !== 8 ||
      ![...fixture.createdTenants, ...fixture.createdUsers].every(id => Number.isSafeInteger(id) && id > 0))
    throw new Error("Refusing unrecognized synthetic fixture metadata.");
  const tenants = await db.select().from(schema.tenants).where(inArray(schema.tenants.id, fixture.createdTenants));
  const users = await db.select().from(schema.users).where(inArray(schema.users.id, fixture.createdUsers));
  if (tenants.length !== 2 || users.length !== 8 ||
      tenants.some(row => !row.slug.startsWith(`${fixture.prefix}-`)) ||
      users.some(row => !row.openId.startsWith(`${fixture.prefix}-`)))
    throw new Error("Refusing fixture action: synthetic identities did not match every supplied ID.");
  if (phase === "cleanup-browser") {
    await cleanupFixtures(fixture.createdTenants, fixture.createdUsers);
    unlinkSync(output);
    console.log("Validated synthetic browser fixtures and their SQL locks removed.");
  } else {
    const { sdk } = await import("../server/_core/sdk");
    const { COOKIE_NAME } = await import("../shared/const");
    const labels: Record<string, string> = { owner: "owner", adminA: "staff-a", adminB: "staff-b", analyst: "analyst", customerA: "customer-a", customerB: "customer-b", inactive: "inactive" };
    for (const [label, suffix] of Object.entries(labels)) {
      const user = users.find(row => row.openId === `${fixture.prefix}-${suffix}`);
      if (!user) throw new Error("Synthetic session principal missing.");
      fixture.sessions[label] = { name: COOKIE_NAME, value: await sdk.createSessionToken(user.openId, { name: user.name ?? "Synthetic", expiresInMs: 600_000 }) };
    }
    writeFileSync(output, JSON.stringify(fixture), { mode: 0o600 }); chmodSync(output, 0o600);
    console.log("Validated synthetic sessions refreshed for ten minutes; no session values printed.");
  }
  process.exit(0);
}
const nonce = randomUUID().replaceAll("-", "").slice(0, 16);
const prefix = `completion-e2e-${nonce}`;
const createdTenants: number[] = [];
const createdUsers: number[] = [];
const checks: string[] = [];
function caller(user: User | null) {
  return appRouter.createCaller({ user, req: { protocol: "http", headers: {} }, res: { clearCookie() {} } } as unknown as TrpcContext);
}
async function denied(action: () => Promise<unknown>, allowed = ["FORBIDDEN", "NOT_FOUND", "UNAUTHORIZED", "PRECONDITION_FAILED"]) {
  await assert.rejects(action, (error: unknown) => allowed.includes(String((error as { code?: string }).code)), "Expected an explicit scope/authority rejection");
}
const key = () => randomUUID();
let retain = false;
try {
  for (const suffix of ["a", "b"]) {
    const slug = `${prefix}-${suffix}`;
    await db.insert(schema.tenants).values({ name: `Synthetic completion test ${suffix}`, slug, status: "trial" });
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.slug, slug));
    assert(tenant); createdTenants.push(tenant.id);
  }
  async function user(label: string, role: User["role"], tenantId: number | null, active = true) {
    const openId = `${prefix}-${label}`;
    await db!.insert(schema.users).values({ openId, name: `Synthetic ${label}`, role, tenantId, isActive: active, loginMethod: "synthetic-integration" });
    const [result] = await db!.select().from(schema.users).where(eq(schema.users.openId, openId));
    assert(result); createdUsers.push(result.id); return result;
  }
  const [tenantA, tenantB] = createdTenants;
  const owner = await user("owner", "platform_owner", tenantA);
  const adminA = await user("staff-a", "tenant_admin", tenantA);
  const adminB = await user("staff-b", "tenant_admin", tenantB);
  const analyst = await user("analyst", "analyst", tenantA);
  const customerA = await user("customer-a", "user", tenantA);
  const customerB = await user("customer-b", "user", tenantB);
  const inactive = await user("inactive", "tenant_admin", tenantA, false);
  const unlinked = await user("unlinked", "tenant_admin", null);
  const o = caller(owner), a = caller(adminA), b = caller(adminB), c = caller(customerA), d = caller(customerB), n = caller(analyst);

  await denied(() => caller(null).servicing.context());
  await denied(() => caller(inactive).servicing.context());
  await denied(() => c.tenants.list());
  await denied(() => a.tenants.list());
  await denied(() => a.users.list());
  await denied(() => a.platform.stats());
  await denied(() => a.tenantCustomers.list({ tenantId: tenantB }));
  await denied(() => b.tenantOverview.summary({ tenantId: tenantA }));
  await denied(() => caller(unlinked).tenantCustomers.list({ tenantId: tenantA }));
  await denied(() => a.agents.toggle({ tenantId: tenantB, agentName: "Fraud Detection", isEnabled: true }));
  await denied(() => c.credit.score({ tenantId: tenantB, customerId: "synthetic-customer", applicantName: "Synthetic", monthlyIncome: 1000, requestedAmount: 1000, employmentStatus: "salaried" }));
  checks.push("Unauthenticated/inactive/customer/analyst/unlinked and cross-tenant legacy authority boundaries");

  const directory1 = await c.servicing.initializeDirectory();
  const directory2 = await c.servicing.initializeDirectory();
  assert.equal(directory1.profile?.reference, directory2.profile?.reference);
  assert.equal(directory1.accounts.length, 2);
  assert.equal(directory1.beneficiaries.length, 4);
  assert.equal(directory1.profile?.identityStatus, "synthetic_not_verified");
  const foreignDirectory = await d.servicing.initializeDirectory();
  assert.notEqual(foreignDirectory.profile?.reference, directory1.profile?.reference);
  const withDraft = await c.servicing.saveBeneficiaryDraft({ name: "Synthetic draft", bank: "Demonstration bank", accountSuffix: "1234" });
  assert.equal(withDraft.drafts.at(-1)?.verification, "unverified_draft");
  assert.equal(withDraft.beneficiaries.length, 4, "New drafts must not expand executable catalogue");
  checks.push("Idempotent per-customer synthetic directory and non-executable beneficiary draft");

  const createInput = { kind: "support" as const, subject: "Synthetic integration request", description: "Please explain a sample entry; no secrets or real account data.", idempotencyKey: key() };
  const request = await c.servicing.requests.create(createInput);
  const same = await c.servicing.requests.create(createInput);
  assert.equal(same.id, request.id);
  await denied(() => c.servicing.requests.create({ ...createInput, description: "Different content with reused key" }), ["CONFLICT"]);
  await denied(() => c.servicing.requests.create({ ...createInput, tenantId: tenantB, idempotencyKey: key() }));
  await denied(() => c.servicing.requests.create({ ...createInput, kind: "aml_review", idempotencyKey: key() }));
  await denied(() => c.servicing.requests.create({ ...createInput, linkedCaseId: randomUUID(), idempotencyKey: key() }));
  await denied(() => d.servicing.requests.get({ id: request.id }));
  await denied(() => b.servicing.requests.get({ id: request.id }));
  const ownList = await c.servicing.requests.list({ limit: 20 });
  assert(ownList.items.some(item => item.id === request.id));
  const otherList = await d.servicing.requests.list({ limit: 20 });
  assert(!otherList.items.some(item => item.id === request.id));
  const ownerRetail = await o.servicing.requests.create({ ...createInput, audience: "customer", subject: "Owner own retail request", idempotencyKey: key() });
  const ownerRetailList = await o.servicing.requests.list({ audience: "customer", limit: 100 });
  assert(ownerRetailList.items.some(item => item.id === ownerRetail.id));
  assert(ownerRetailList.items.every(item => item.customerUserId === owner.id && item.kind === "support"));
  assert(!ownerRetailList.items.some(item => item.id === request.id), "Retail network response must not contain another customer's request even for owner preview");
  await denied(() => o.servicing.requests.get({ id: request.id, audience: "customer" }));
  await denied(() => o.servicing.requests.list({ audience: "customer", tenantId: tenantB }));
  await denied(() => o.servicing.requests.create({ ...createInput, audience: "customer", kind: "aml_review", idempotencyKey: key() }));
  await denied(() => o.servicing.requests.update({ id: ownerRetail.id, audience: "customer", action: "close", expectedVersion: ownerRetail.version, idempotencyKey: key(), message: "Retail must not inherit staff closure" }));
  assert.equal((await o.servicing.requests.get({ id: request.id })).request.id, request.id, "Explicit operations owner behavior remains available outside retail audience");
  await denied(() => n.servicing.requests.update({ id: request.id, expectedVersion: request.version, idempotencyKey: key(), action: "close", message: "Synthetic closure attempt" }));
  const assigned = await a.servicing.requests.update({ id: request.id, expectedVersion: request.version, idempotencyKey: key(), action: "assign_to_me", message: "Assigned to synthetic tenant reviewer" });
  const race = await Promise.allSettled([
    a.servicing.requests.update({ id: request.id, expectedVersion: assigned.version, idempotencyKey: key(), action: "investigate", message: "Synthetic investigation" }),
    a.servicing.requests.update({ id: request.id, expectedVersion: assigned.version, idempotencyKey: key(), action: "reply", message: "Synthetic internal reply" }),
  ]);
  assert.equal(race.filter(result => result.status === "fulfilled").length, 1, "Concurrent stale writes must not both commit");
  const detail = await a.servicing.requests.get({ id: request.id });
  const replyInput = { id: request.id, expectedVersion: detail.request.version, idempotencyKey: key(), action: "reply" as const, message: "Prototype response recorded, not sent to a bank." };
  await a.servicing.requests.update(replyInput);
  await a.servicing.requests.update(replyInput);
  const finalDetail = await c.servicing.requests.get({ id: request.id });
  assert.equal(finalDetail.events.filter(event => event.message === replyInput.message).length, 1);
  assert.equal(finalDetail.request.version, detail.request.version + 1);
  assert.equal(finalDetail.request.status === "closed", false);
  const inbox = await c.servicing.notifications.list();
  assert(inbox.items.some(item => item.requestId === request.id));
  const notification = inbox.items.find(item => item.requestId === request.id)!;
  await denied(() => d.servicing.notifications.markRead({ id: notification.id }));
  await c.servicing.notifications.markRead({ id: notification.id });
  await c.servicing.notifications.markRead({ id: notification.id });
  assert((await c.servicing.notifications.list()).items.find(item => item.id === notification.id)?.readAt);
  checks.push("Real-SQL support handoff, role separation, ownership, concurrent version checks, replay and recipient isolation");

  const settings = await a.servicing.settings.get({});
  await denied(() => n.servicing.settings.save({ tenantId: tenantA, expectedVersion: settings.version, reviewThreshold: 50, escalationThreshold: 80, inAppEnabled: true, reason: "Synthetic settings test", idempotencyKey: key() }));
  const savedSettings = await a.servicing.settings.save({ tenantId: tenantA, expectedVersion: settings.version, reviewThreshold: 55, escalationThreshold: 85, inAppEnabled: true, reason: "Synthetic settings test", idempotencyKey: key() });
  assert.equal((await a.servicing.settings.get({})).reviewThreshold, 55);
  await denied(() => a.servicing.settings.save({ tenantId: tenantA, expectedVersion: settings.version, reviewThreshold: 60, escalationThreshold: 90, inAppEnabled: true, reason: "Stale synthetic settings test", idempotencyKey: key() }), ["CONFLICT"]);
  assert.equal(savedSettings.version, settings.version + 1);
  await denied(() => b.servicing.settings.get({ tenantId: tenantA }));
  checks.push("Versioned inert settings persist, reject stale/cross-tenant/analyst writes");

  const report = await a.servicing.requests.create({ kind: "report", subject: "Synthetic servicing draft report", description: "Local synthetic records snapshot; not a regulatory filing.", idempotencyKey: key() });
  assert(report.artifact);
  assert.equal(report.artifact.scopeTenantId, tenantA);
  assert.equal(report.artifact.source, "sql_prototype");
  assert(report.artifact.digest);
  assert(report.artifact.rows.some(row => row.reference === request.reference));
  checks.push("Persisted scoped report snapshot has stable source, coverage and digest");

  const invoice = await o.servicing.billing.create({ tenantId: tenantA, period: "2026-12", amount: "1234.56", idempotencyKey: key() });
  assert.equal(invoice.amountMinor, "123456");
  await denied(() => a.servicing.billing.list({}));
  await denied(() => o.servicing.billing.create({ tenantId: tenantA, period: "2026-12", amount: "2345.67", idempotencyKey: key() }), ["CONFLICT"]);
  await denied(() => o.servicing.billing.transition({ id: invoice.id, expectedVersion: invoice.version, action: "settle_sample", reason: "Invalid direct sample settlement", idempotencyKey: key() }), ["CONFLICT", "PRECONDITION_FAILED", "BAD_REQUEST"]);
  const issued = await o.servicing.billing.transition({ id: invoice.id, expectedVersion: invoice.version, action: "issue", reason: "Issue synthetic invoice only", idempotencyKey: key() });
  const settled = await o.servicing.billing.transition({ id: invoice.id, expectedVersion: issued.version, action: "settle_sample", reason: "Manual sample settlement; no funds collected", idempotencyKey: key() });
  assert.equal(settled.status, "settled_sample");
  assert.equal((await o.servicing.billing.list({ tenantId: tenantA })).totalsMinor.settled, "123456");
  checks.push("Exact-amount invoice uniqueness and reasoned draft/issue/sample-settlement lifecycle");
  const ownerRetailInbox = await o.servicing.notifications.list({ audience: "customer" });
  assert(ownerRetailInbox.items.length > 0);
  assert(ownerRetailInbox.items.every(item => item.requestId === ownerRetail.id), "Retail owner inbox must contain only the owner's support, not staff invoice/settings notifications");
  const ownerStaffInbox = await o.servicing.notifications.list();
  const staffOnlyNotice = ownerStaffInbox.items.find(item => item.requestId === null && item.title === "Prototype invoice created");
  assert(staffOnlyNotice, "Explicit staff audience retains the owner's invoice notice");
  await denied(() => o.servicing.notifications.markRead({ id: staffOnlyNotice.id, audience: "customer" }));
  await o.servicing.notifications.markRead({ id: ownerRetailInbox.items[0].id, audience: "customer" });
  checks.push("Real SQL customer inbox predicates separate own support from staff invoices and reject cross-audience mark-read");

  await db.transaction(async tx => {
    await tx.insert(schema.auditLogs).values({ tenantId: tenantA, userId: owner.id, action: "SYNTHETIC_ROLLBACK_MUST_NOT_EXIST", resource: prefix });
    throw new Error("Expected synthetic transaction rollback");
  }).then(() => assert.fail("Rollback test unexpectedly committed"), error => assert.match(String(error), /Expected synthetic transaction rollback/));
  const rolledBack = await db.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, tenantA), eq(schema.auditLogs.action, "SYNTHETIC_ROLLBACK_MUST_NOT_EXIST")));
  assert.equal(rolledBack.length, 0);
  checks.push("SQL rollback leaves no phantom administration event");

  await denied(() => o.users.updateMembership({ userId: owner.id, role: "user", tenantId: tenantA, isActive: false, reason: "Synthetic self-lockout attempt", expectedUpdatedAt: owner.updatedAt.getTime() }));
  const inactiveChange = { userId: inactive.id, role: "tenant_admin" as const, tenantId: tenantB, isActive: true, reason: "Synthetic membership activation", expectedUpdatedAt: inactive.updatedAt.getTime() };
  const activated = await o.users.updateMembership(inactiveChange);
  assert.equal(activated.user.isActive, true);
  await denied(() => o.users.updateMembership(inactiveChange), ["CONFLICT"]);
  await o.users.updateMembership({ ...inactiveChange, tenantId: tenantA, isActive: false, reason: "Restore synthetic inactive fixture", expectedUpdatedAt: activated.user.updatedAt.getTime() });
  const deactivated = await o.users.updateMembership({ userId: adminA.id, role: "tenant_admin", tenantId: tenantA, isActive: false, reason: "Synthetic stale actor denial", expectedUpdatedAt: adminA.updatedAt.getTime() });
  await denied(() => a.servicing.settings.save({ tenantId: tenantA, expectedVersion: savedSettings.version, reviewThreshold: 55, escalationThreshold: 85, inAppEnabled: true, reason: "Stale actor must not write", idempotencyKey: key() }));
  await o.users.updateMembership({ userId: adminA.id, role: "tenant_admin", tenantId: tenantA, isActive: true, reason: "Restore synthetic staff fixture", expectedUpdatedAt: deactivated.user.updatedAt.getTime() });
  checks.push("Real administrative optimistic versions, self-lockout prevention and persisted stale-actor denial");

  const tenantBefore = await o.tenants.byId({ id: tenantB });
  const bSettings = await b.servicing.settings.get({});
  const bSettingsInput = { tenantId: tenantB, expectedVersion: bSettings.version, reviewThreshold: 50, escalationThreshold: 80, inAppEnabled: true, reason: "Synthetic suspension replay test", idempotencyKey: key() };
  await b.servicing.settings.save(bSettingsInput);
  const bRequestInput = { ...createInput, subject: "Synthetic tenant B suspension request", idempotencyKey: key() };
  const bRequest = await d.servicing.requests.create(bRequestInput);
  const suspended = await o.tenants.update({ id: tenantB, data: { status: "suspended" }, reason: "Synthetic tenant suspension", expectedUpdatedAt: tenantBefore.updatedAt.getTime() });
  await denied(() => o.tenants.update({ id: tenantB, data: { status: "active" }, reason: "Stale synthetic tenant update", expectedUpdatedAt: tenantBefore.updatedAt.getTime() }), ["CONFLICT"]);
  for (const action of [
    () => b.tenantOverview.summary({ tenantId: tenantB }),
    () => b.servicing.settings.get({}),
    () => b.servicing.settings.save(bSettingsInput),
    () => d.servicing.requests.list({}),
    () => d.servicing.requests.get({ id: bRequest.id }),
    () => d.servicing.requests.create(bRequestInput),
    () => d.servicing.directory(),
    () => d.servicing.notifications.list(),
    () => b.servicing.audit.list({}),
  ]) await denied(action);
  assert.equal((await o.servicing.requests.get({ id: bRequest.id })).request.id, bRequest.id, "Owner support/lifecycle access remains explicit");
  await o.tenants.update({ id: tenantB, data: { status: "trial" }, reason: "Restore synthetic tenant fixture", expectedUpdatedAt: suspended.tenant.updatedAt.getTime() });
  assert.equal((await b.servicing.settings.save(bSettingsInput)).version, bSettings.version + 1, "Original idempotent snapshot replays only after tenant access restored");
  checks.push("Suspension blocks legacy and servicing reads, new writes and identical-key replay; restored access permits original replay");

  if (phase === "prepare-browser") {
    const output = process.env.SMARTBANK_COMPLETION_FIXTURE_FILE;
    if (!output || !output.startsWith("/tmp/")) throw new Error("Private browser fixture file must be explicitly supplied under /tmp.");
    const { sdk } = await import("../server/_core/sdk");
    const { COOKIE_NAME } = await import("../shared/const");
    const principals = { owner, adminA, adminB, analyst, customerA, customerB, inactive };
    const sessions: Record<string, { name: string; value: string }> = {};
    for (const [label, principal] of Object.entries(principals)) {
      sessions[label] = { name: COOKIE_NAME, value: await sdk.createSessionToken(principal.openId, { name: principal.name ?? "Synthetic", expiresInMs: 600_000 }) };
    }
    writeFileSync(output, JSON.stringify({ prefix, tenantA, tenantB, createdTenants, createdUsers, requestId: request.id, sessions }), { mode: 0o600 });
    chmodSync(output, 0o600);
    retain = true;
    console.log("Private short-lived synthetic browser fixtures prepared (no session values printed).");
  }
  console.log(JSON.stringify({ passed: true, checks, syntheticFixtureCount: createdUsers.length, retainedForBrowser: retain }));
} finally {
  if (!retain && createdTenants.length) {
    await cleanupFixtures(createdTenants, createdUsers);
  }
}
process.exit(0);
