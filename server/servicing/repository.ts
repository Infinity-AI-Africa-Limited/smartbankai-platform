import { randomUUID } from "node:crypto";
import { and, asc, eq, or, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import {
  servicingCommands,
  servicingEvents,
  servicingNotifications,
  servicingScopeLocks,
  servicingSettings,
  tenants,
  users,
} from "../../drizzle/schema";
import type { Actor } from "./domain";
import {
  active,
  assertReplay,
  assertTenantScope,
  digest,
  fail,
  isOwner,
} from "./domain";

export type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Reader = Pick<Database, "select">;
type CommandResult = typeof servicingCommands.$inferSelect.result;
export async function database(): Promise<Database> {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message:
        "The durable internal prototype store is unavailable. No change was saved.",
    });
  return db;
}
/** All public error paths omit SQL details and never fall back to process memory. */
export async function durable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message:
        "The durable internal prototype store is unavailable. Reload before retrying with the same key.",
    });
  }
}
export async function existingTenant(db: Reader, tenantId: number) {
  const [row] = await db
    .select({ id: tenants.id, name: tenants.name, status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!row) fail("NOT_FOUND", "Tenant not found.");
  return row;
}
/** Shared lifecycle boundary. Undefined is owner-global; zero is only the
 * existing development banking-owner scope. Locking reads see current status
 * and serialize suspension with writes, including saved command-result replays. */
export async function authorizeTenant(
  db: Reader,
  actor: Actor,
  tenantId: number | undefined,
  lock = false
) {
  assertTenantScope(actor, tenantId);
  if (tenantId === undefined || tenantId === 0) return null;
  const query = db
    .select({ id: tenants.id, name: tenants.name, status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  const [tenant] = await (lock ? query.for("update") : query);
  if (!tenant) fail("NOT_FOUND", "Tenant not found.");
  if (
    !isOwner(actor) &&
    tenant.status !== "active" &&
    tenant.status !== "trial"
  )
    fail("FORBIDDEN", "This tenant is not active.");
  return tenant;
}
export async function locked<T>(
  actor: Actor,
  tenantId: number,
  work: (tx: Transaction) => Promise<T>
): Promise<T> {
  active(actor);
  const db = await database();
  return db.transaction(async tx => {
    // Match legacy administration: sorted owner locks, then actor, then tenant.
    // Never hold a scope/tenant lock while waiting for principal locks.
    if (isOwner(actor))
      await tx
        .select({ id: users.id })
        .from(users)
        .where(or(eq(users.role, "platform_owner"), eq(users.role, "admin")))
        .orderBy(asc(users.id))
        .for("update");
    const [persisted] = await tx
      .select({
        id: users.id,
        role: users.role,
        tenantId: users.tenantId,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.id, actor.id))
      .limit(1)
      .for("update");
    if (
      !persisted ||
      !persisted.isActive ||
      persisted.role !== actor.role ||
      persisted.tenantId !== actor.tenantId
    )
      fail("FORBIDDEN", "Your membership changed. Reload your session.");
    await authorizeTenant(tx, actor, tenantId, true);
    const scopeKey = `servicing:${tenantId}`;
    await tx
      .insert(servicingScopeLocks)
      .values({ scopeKey })
      .onDuplicateKeyUpdate({ set: { scopeKey } });
    await tx
      .select()
      .from(servicingScopeLocks)
      .where(eq(servicingScopeLocks.scopeKey, scopeKey))
      .for("update");
    return work(tx);
  });
}
export async function command<R extends CommandResult>(
  actor: Actor,
  tenantId: number,
  operation: string,
  input: { idempotencyKey: string },
  kind: R["kind"],
  work: (tx: Transaction) => Promise<R>
): Promise<R> {
  const fingerprint = digest({ operation, input });
  const id = digest({
    tenantId,
    actorUserId: actor.id,
    key: input.idempotencyKey,
  });
  return locked(actor, tenantId, async tx => {
    const [previous] = await tx
      .select()
      .from(servicingCommands)
      .where(eq(servicingCommands.id, id))
      .limit(1)
      .for("update");
    if (previous) {
      assertReplay(previous.fingerprint, fingerprint);
      if (previous.result.kind !== kind)
        fail(
          "CONFLICT",
          "The idempotency result belongs to another operation."
        );
      return previous.result as R;
    }
    const result = await work(tx);
    await tx.insert(servicingCommands).values({
      id,
      tenantId,
      actorUserId: actor.id,
      idempotencyKey: input.idempotencyKey,
      fingerprint,
      result,
      createdAt: Date.now(),
    });
    return result;
  });
}
export async function appendEvent(
  tx: Transaction,
  actor: Actor,
  tenantId: number,
  requestId: string,
  action: string,
  message: string,
  now = Date.now()
) {
  const event = {
    id: randomUUID(),
    requestId,
    tenantId,
    actorUserId: actor.id,
    action,
    message,
    createdAt: now,
  };
  await tx.insert(servicingEvents).values(event);
  return event;
}
/** Generic text only: a notification cannot carry customer replies, raw inputs or credentials. */
export async function notify(
  tx: Transaction,
  tenantId: number,
  recipientUserId: number,
  requestId: string | null,
  title: string,
  now = Date.now()
) {
  const [settings] = await tx
    .select({ enabled: servicingSettings.inAppEnabled })
    .from(servicingSettings)
    .where(eq(servicingSettings.tenantId, tenantId))
    .limit(1);
  if (settings && !settings.enabled) return;
  const [recipient] = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.id, recipientUserId),
        eq(users.isActive, true),
        sql`(${users.tenantId} = ${tenantId} OR ${users.role} IN ('platform_owner', 'admin'))`
      )
    )
    .limit(1);
  if (!recipient) return;
  await tx.insert(servicingNotifications).values({
    id: randomUUID(),
    tenantId,
    recipientUserId,
    requestId,
    title,
    body: "An internal SQL prototype record was updated. Open the record to review. No bank action occurred.",
    readAt: null,
    createdAt: now,
  });
}
