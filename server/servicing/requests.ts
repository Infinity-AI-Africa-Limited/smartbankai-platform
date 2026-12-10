import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq } from "drizzle-orm";
import {
  bankingCases,
  servicingEvents,
  servicingRequests,
} from "../../drizzle/schema";
import type {
  ReportArtifact,
  RequestCreateInput,
  RequestListInput,
  RequestUpdateInput,
  ServiceRequest,
} from "../../shared/servicing";
import { SANDBOX_ACTIVITY } from "../banking/intents";
import { experienceMode } from "../banking/policy";
import type { Actor } from "./domain";
import {
  active,
  assertVersion,
  canReadRequest,
  customerTenant,
  digest,
  fail,
  isOwner,
  isStaff,
  nextRequestStatus,
  requestScope,
  staffTenant,
} from "./domain";
import {
  appendEvent,
  authorizeTenant,
  command,
  database,
  notify,
  type Reader,
} from "./repository";

type RequestRow = typeof servicingRequests.$inferSelect;
export function requestDto(row: RequestRow): ServiceRequest {
  return {
    id: row.id,
    reference: row.reference,
    tenantId: row.tenantId,
    customerUserId: row.customerUserId,
    kind: row.kind,
    subject: row.subject,
    description: row.description,
    status: row.status,
    assignedToUserId: row.assignedToUserId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.linkedCaseId ? { linkedCaseId: row.linkedCaseId } : {}),
    ...(row.sampleEntryId ? { sampleEntryId: row.sampleEntryId } : {}),
    ...(row.artifact ? { artifact: row.artifact } : {}),
  };
}
function scopeFilter(actor: Actor, tenantId?: number, ownOnly = false) {
  return and(
    tenantId === undefined
      ? undefined
      : eq(servicingRequests.tenantId, tenantId),
    isStaff(actor) && !ownOnly ? undefined : eq(servicingRequests.customerUserId, actor.id),
    isStaff(actor) && !ownOnly ? undefined : eq(servicingRequests.kind, "support")
  );
}
function ownSupportScope(actor: Actor, requested?: number) {
  const tenantId = customerTenant(actor);
  if (requested !== undefined && requested !== tenantId)
    fail("FORBIDDEN", "This tenant is outside your scope.");
  return tenantId;
}
async function scopedRequest(
  db: Reader,
  actor: Actor,
  id: string,
  ownOnly = false
): Promise<ServiceRequest> {
  const tenantId = ownOnly ? ownSupportScope(actor) : isOwner(actor) ? undefined : requestScope(actor);
  await authorizeTenant(db, actor, tenantId);
  const [row] = await db
    .select()
    .from(servicingRequests)
    .where(and(eq(servicingRequests.id, id), scopeFilter(actor, tenantId, ownOnly)))
    .limit(1);
  if (!row) fail("NOT_FOUND", "Internal request not found.");
  const result = requestDto(row);
  canReadRequest(actor, result);
  return result;
}
export async function listRequests(actor: Actor, input: RequestListInput) {
  const ownOnly = input.audience === "customer";
  const tenantId = ownOnly ? ownSupportScope(actor, input.tenantId) : requestScope(actor, input.tenantId);
  if ((!isStaff(actor) || ownOnly) && input.kind && input.kind !== "support")
    fail("FORBIDDEN", "Customers may only read their own support threads.");
  const db = await database();
  const where = and(
    scopeFilter(actor, tenantId, ownOnly),
    input.kind ? eq(servicingRequests.kind, input.kind) : undefined,
    input.status ? eq(servicingRequests.status, input.status) : undefined
  );
  return db.transaction(async tx => {
    await authorizeTenant(tx, actor, tenantId);
    const [{ total }] = await tx
      .select({ total: count() })
      .from(servicingRequests)
      .where(where);
    const items = await tx
      .select()
      .from(servicingRequests)
      .where(where)
      .orderBy(desc(servicingRequests.createdAt), desc(servicingRequests.id))
      .limit(input.limit)
      .offset(input.offset);
    return {
      items: items.map(requestDto),
      total,
      limit: input.limit,
      offset: input.offset,
    };
  });
}
export async function getRequest(actor: Actor, id: string, ownOnly = false) {
  active(actor);
  const db = await database();
  return db.transaction(async tx => {
    const request = await scopedRequest(tx, actor, id, ownOnly);
    // Bound each thread before its next write; at most 201 events including create.
    const events = await tx
      .select()
      .from(servicingEvents)
      .where(
        and(
          eq(servicingEvents.requestId, id),
          eq(servicingEvents.tenantId, request.tenantId)
        )
      )
      .orderBy(asc(servicingEvents.createdAt), asc(servicingEvents.id))
      .limit(201);
    return { request, events };
  });
}
export async function createRequest(
  actor: Actor,
  input: RequestCreateInput
): Promise<ServiceRequest> {
  active(actor);
  const ownOnly = input.audience === "customer";
  if (ownOnly && input.kind !== "support")
    fail("FORBIDDEN", "Customers may only create their own support threads.");
  if (input.kind !== "support" && !isStaff(actor))
    fail("FORBIDDEN", "Internal reviews and reports require staff access.");
  const tenantId = ownOnly ? ownSupportScope(actor, input.tenantId) :
    input.kind === "support" && isOwner(actor) && input.tenantId === undefined
      ? customerTenant(actor)
      : input.kind === "support" && !isStaff(actor)
        ? requestScope(actor, input.tenantId)!
        : staffTenant(actor, input.tenantId, true)!;
  if (
    input.sampleEntryId &&
    (experienceMode() !== "sandbox" ||
      !SANDBOX_ACTIVITY.some(row => row.id === input.sampleEntryId))
  )
    fail("BAD_REQUEST", "Select an existing sandbox activity reference.");
  const result = await command(
    actor,
    tenantId,
    "requests.create",
    input,
    "request",
    async tx => {
      if (input.linkedCaseId) {
        const [linked] = await tx
          .select({ id: bankingCases.id })
          .from(bankingCases)
          .where(
            and(
              eq(bankingCases.id, input.linkedCaseId),
              eq(bankingCases.tenantId, tenantId),
              isStaff(actor) && !ownOnly ? undefined : eq(bankingCases.userId, actor.id)
            )
          )
          .limit(1);
        if (!linked)
          fail("NOT_FOUND", "Approval case not found in your scope.");
      }
      const now = Date.now();
      const id = randomUUID();
      let artifact: ReportArtifact | undefined;
      if (input.kind === "report") {
        const [{ total }] = await tx
          .select({ total: count() })
          .from(servicingRequests)
          .where(eq(servicingRequests.tenantId, tenantId));
        const rows = await tx
          .select({
            reference: servicingRequests.reference,
            kind: servicingRequests.kind,
            status: servicingRequests.status,
            createdAt: servicingRequests.createdAt,
          })
          .from(servicingRequests)
          .where(eq(servicingRequests.tenantId, tenantId))
          .orderBy(
            desc(servicingRequests.createdAt),
            desc(servicingRequests.id)
          )
          .limit(100);
        const data = {
          title: "Internal servicing snapshot",
          source: "sql_prototype" as const,
          asOf: now,
          scopeTenantId: tenantId,
          coverage: `Latest ${rows.length} of ${total} scoped internal servicing records at creation; maximum 100. Excludes this report.`,
          rows,
          disclaimer:
            "Internal synthetic prototype only. Not a bank statement, regulatory filing, model decision, or externally witnessed evidence.",
        };
        artifact = { ...data, digest: digest(data) };
      }
      const request: ServiceRequest = {
        id,
        reference: `SR-${id.toUpperCase()}`,
        tenantId,
        customerUserId: actor.id,
        kind: input.kind,
        subject: input.subject,
        description: input.description,
        status: "open",
        assignedToUserId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
        ...(input.linkedCaseId ? { linkedCaseId: input.linkedCaseId } : {}),
        ...(input.sampleEntryId ? { sampleEntryId: input.sampleEntryId } : {}),
        ...(artifact ? { artifact } : {}),
      };
      await tx
        .insert(servicingRequests)
        .values({
          ...request,
          linkedCaseId: input.linkedCaseId ?? null,
          sampleEntryId: input.sampleEntryId ?? null,
          artifact: artifact ?? null,
        });
      await appendEvent(
        tx,
        actor,
        tenantId,
        id,
        "request_created",
        "Internal prototype request opened. No bank command or regulated disposition was performed.",
        now
      );
      await notify(tx, tenantId, actor.id, id, "Internal request opened", now);
      return { kind: "request" as const, value: request };
    }
  );
  return result.value;
}
export async function updateRequest(
  actor: Actor,
  input: RequestUpdateInput
): Promise<ServiceRequest> {
  active(actor);
  const ownOnly = input.audience === "customer";
  if (ownOnly && input.action !== "reply")
    fail("FORBIDDEN", "Customers may only reply to their own support threads.");
  const before = await scopedRequest(await database(), actor, input.id, ownOnly);
  // Authorize the operation before looking up an idempotency result.
  if (!isStaff(actor) && input.action !== "reply")
    fail("FORBIDDEN", "Customers may only reply to their own support threads.");
  if (
    (input.action === "review" || input.action === "close") &&
    !isOwner(actor) &&
    actor.role !== "tenant_admin"
  )
    fail("FORBIDDEN", "Administrator review is required.");
  const result = await command(
    actor,
    before.tenantId,
    "requests.update",
    input,
    "request",
    async tx => {
      const [row] = await tx
        .select()
        .from(servicingRequests)
        .where(
          and(
            eq(servicingRequests.id, input.id),
            eq(servicingRequests.tenantId, before.tenantId)
          )
        )
        .limit(1)
        .for("update");
      if (!row) fail("NOT_FOUND", "Internal request not found.");
      const current = requestDto(row);
      canReadRequest(actor, current);
      assertVersion(current.version, input.expectedVersion);
      if (current.version >= 201)
        fail(
          "PRECONDITION_FAILED",
          "This bounded prototype thread reached its 200-update limit. Open a new internal request."
        );
      const status = nextRequestStatus(actor, current, input.action);
      const now = Math.max(Date.now(), current.updatedAt + 1);
      const updated: ServiceRequest = {
        ...current,
        status,
        assignedToUserId:
          input.action === "assign_to_me" ? actor.id : current.assignedToUserId,
        version: current.version + 1,
        updatedAt: now,
      };
      await tx
        .update(servicingRequests)
        .set({
          status,
          assignedToUserId: updated.assignedToUserId,
          version: updated.version,
          updatedAt: now,
        })
        .where(
          and(
            eq(servicingRequests.id, input.id),
            eq(servicingRequests.version, input.expectedVersion)
          )
        );
      await appendEvent(
        tx,
        actor,
        before.tenantId,
        input.id,
        input.action,
        input.message,
        now
      );
      const recipients = new Set([
        current.customerUserId,
        actor.id,
        ...(updated.assignedToUserId ? [updated.assignedToUserId] : []),
      ]);
      for (const recipient of Array.from(recipients))
        await notify(
          tx,
          before.tenantId,
          recipient,
          input.id,
          "Internal request updated",
          now
        );
      return { kind: "request" as const, value: updated };
    }
  );
  return result.value;
}
