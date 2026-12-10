import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  servicingEvents,
  servicingNotifications,
  servicingRequests,
  servicingSettings,
} from "../../drizzle/schema";
import type {
  Notification,
  NotificationListInput,
  ServicingContext,
  ServicingSettings,
  SettingsSaveInput,
} from "../../shared/servicing";
import { auditListSchema } from "../../shared/servicing";
import { experienceMode } from "../banking/policy";
import type { Actor } from "./domain";
import {
  active,
  assertVersion,
  customerTenant,
  fail,
  isOwner,
  isStaff,
  requireManager,
  staffTenant,
} from "./domain";
import {
  appendEvent,
  authorizeTenant,
  command,
  database,
  locked,
  notify,
} from "./repository";

export async function getContext(actor: Actor): Promise<ServicingContext> {
  active(actor);
  const tenantId = isOwner(actor)
    ? (actor.tenantId ?? undefined)
    : isStaff(actor)
      ? staffTenant(actor)
      : customerTenant(actor);
  const db = await database();
  const tenant = await authorizeTenant(db, actor, tenantId);
  const mode = experienceMode();
  return {
    user: {
      id: actor.id,
      name: actor.name,
      role: actor.role,
      tenantId: actor.tenantId,
      isActive: actor.isActive,
    },
    tenant,
    capabilities: [
      {
        name: "internal_servicing",
        status: "sql_prototype",
        reason:
          "Durable internal records only; no banking or regulatory decision authority.",
      },
      {
        name: "synthetic_directory",
        status:
          mode === "sandbox"
            ? "explicit_initialization_required"
            : "disconnected",
        reason:
          "Owned sample data only; identity is not verified; beneficiary drafts never become executable.",
      },
      {
        name: "staff_reviews",
        status: isStaff(actor) ? "internal_only" : "forbidden",
        reason:
          "Human-authored internal review records, not approvals, blocks or AML filings.",
      },
      {
        name: "prototype_billing",
        status: isOwner(actor) ? "sample_ledger" : "forbidden",
        reason:
          "Stable SQL prototype invoices; sample settlement does not collect funds.",
      },
      ...[
        "live_bank",
        "live_ml",
        "hsm",
        "external_notifications",
        "regulatory_filing",
        "external_evidence_witness",
      ].map(name => ({
        name,
        status: "disconnected",
        reason: "Not connected or activated by this prototype.",
      })),
    ],
    source: "sql_prototype",
    asOf: Date.now(),
  };
}
const defaults = (): ServicingSettings => ({
  version: 0,
  reviewThreshold: 50,
  escalationThreshold: 80,
  inAppEnabled: true,
  updatedAt: 0,
  source: "sql_prototype",
});
export async function getSettings(
  actor: Actor,
  requested?: number
): Promise<ServicingSettings> {
  const tenantId = staffTenant(actor, requested, true)!;
  const db = await database();
  await authorizeTenant(db, actor, tenantId);
  const [row] = await db
    .select()
    .from(servicingSettings)
    .where(eq(servicingSettings.tenantId, tenantId))
    .limit(1);
  if (!row) return defaults();
  return {
    version: row.version,
    reviewThreshold: row.reviewThreshold,
    escalationThreshold: row.escalationThreshold,
    inAppEnabled: row.inAppEnabled,
    updatedAt: row.updatedAt,
    source: "sql_prototype",
  };
}
export async function saveSettings(
  actor: Actor,
  input: SettingsSaveInput
): Promise<ServicingSettings> {
  requireManager(actor);
  const tenantId = staffTenant(actor, input.tenantId, true)!;
  const result = await command(
    actor,
    tenantId,
    "settings.save",
    input,
    "settings",
    async tx => {
      const [previous] = await tx
        .select()
        .from(servicingSettings)
        .where(eq(servicingSettings.tenantId, tenantId))
        .limit(1)
        .for("update");
      assertVersion(previous?.version ?? 0, input.expectedVersion);
      const now = Date.now();
      const value: ServicingSettings = {
        version: (previous?.version ?? 0) + 1,
        reviewThreshold: input.reviewThreshold,
        escalationThreshold: input.escalationThreshold,
        inAppEnabled: input.inAppEnabled,
        updatedAt: now,
        source: "sql_prototype",
      };
      const row = {
        tenantId,
        version: value.version,
        reviewThreshold: value.reviewThreshold,
        escalationThreshold: value.escalationThreshold,
        inAppEnabled: value.inAppEnabled,
        updatedAt: now,
      };
      if (previous)
        await tx
          .update(servicingSettings)
          .set(row)
          .where(
            and(
              eq(servicingSettings.tenantId, tenantId),
              eq(servicingSettings.version, input.expectedVersion)
            )
          );
      else await tx.insert(servicingSettings).values(row);
      await appendEvent(
        tx,
        actor,
        tenantId,
        `settings:${tenantId}`,
        "settings_saved",
        input.reason,
        now
      );
      await notify(
        tx,
        tenantId,
        actor.id,
        null,
        "Internal prototype settings saved",
        now
      );
      return { kind: "settings" as const, value };
    }
  );
  return result.value;
}
export async function listAudit(
  actor: Actor,
  input: z.infer<typeof auditListSchema>
) {
  const tenantId = staffTenant(actor, input.tenantId);
  const db = await database();
  const where = and(
    tenantId === undefined ? undefined : eq(servicingEvents.tenantId, tenantId),
    input.query
      ? sql`(LOCATE(LOWER(${input.query}), LOWER(${servicingEvents.action})) > 0 OR LOCATE(LOWER(${input.query}), LOWER(${servicingEvents.message})) > 0 OR LOCATE(LOWER(${input.query}), LOWER(${servicingEvents.requestId})) > 0)`
      : undefined
  );
  return db.transaction(async tx => {
    await authorizeTenant(tx, actor, tenantId);
    const [{ total }] = await tx
      .select({ total: count() })
      .from(servicingEvents)
      .where(where);
    const items = await tx
      .select()
      .from(servicingEvents)
      .where(where)
      .orderBy(desc(servicingEvents.createdAt), desc(servicingEvents.id))
      .limit(input.limit)
      .offset(input.offset);
    return { items, total, limit: input.limit, offset: input.offset };
  });
}
function inboxTenant(actor: Actor, customerAudience: boolean) {
  active(actor);
  if (customerAudience) return customerTenant(actor);
  return isOwner(actor)
    ? undefined
    : isStaff(actor)
      ? staffTenant(actor)
      : customerTenant(actor);
}
function inboxFilter(
  actor: Actor,
  tenantId: number | undefined,
  customerAudience: boolean
) {
  return and(
    eq(servicingNotifications.recipientUserId, actor.id),
    tenantId === undefined
      ? undefined
      : eq(servicingNotifications.tenantId, tenantId),
    customerAudience
      ? sql`EXISTS (SELECT 1 FROM ${servicingRequests} WHERE ${servicingRequests.id} = ${servicingNotifications.requestId} AND ${servicingRequests.tenantId} = ${servicingNotifications.tenantId} AND ${servicingRequests.tenantId} = ${tenantId} AND ${servicingRequests.customerUserId} = ${actor.id} AND ${servicingRequests.kind} = 'support')`
      : undefined
  );
}
export async function listNotifications(
  actor: Actor,
  input?: NotificationListInput
): Promise<{ items: Notification[]; unreadCount: number }> {
  const customerAudience = input?.audience === "customer" || !isStaff(actor);
  const tenantId = inboxTenant(actor, customerAudience);
  const db = await database();
  return db.transaction(async tx => {
    await authorizeTenant(tx, actor, tenantId);
    const filter = inboxFilter(actor, tenantId, customerAudience);
    const [{ unreadCount }] = await tx
      .select({ unreadCount: count() })
      .from(servicingNotifications)
      .where(and(filter, isNull(servicingNotifications.readAt)));
    const rows = await tx
      .select({
        id: servicingNotifications.id,
        title: servicingNotifications.title,
        body: servicingNotifications.body,
        requestId: servicingNotifications.requestId,
        readAt: servicingNotifications.readAt,
        createdAt: servicingNotifications.createdAt,
      })
      .from(servicingNotifications)
      .where(filter)
      .orderBy(
        desc(servicingNotifications.createdAt),
        desc(servicingNotifications.id)
      )
      .limit(100);
    return { items: rows, unreadCount };
  });
}
export async function markNotificationRead(
  actor: Actor,
  id: string,
  input?: NotificationListInput
): Promise<{ success: true }> {
  const customerAudience = input?.audience === "customer" || !isStaff(actor);
  const tenantId = inboxTenant(actor, customerAudience);
  const db = await database();
  await authorizeTenant(db, actor, tenantId);
  const filter = inboxFilter(actor, tenantId, customerAudience);
  const [before] = await db
    .select({ tenantId: servicingNotifications.tenantId })
    .from(servicingNotifications)
    .where(and(eq(servicingNotifications.id, id), filter))
    .limit(1);
  if (!before) fail("NOT_FOUND", "Notification not found.");
  return locked(actor, before.tenantId, async tx => {
    const [row] = await tx
      .select()
      .from(servicingNotifications)
      .where(and(eq(servicingNotifications.id, id), filter))
      .limit(1)
      .for("update");
    if (!row) fail("NOT_FOUND", "Notification not found.");
    if (row.readAt === null) {
      await tx
        .update(servicingNotifications)
        .set({ readAt: Date.now() })
        .where(
          and(
            eq(servicingNotifications.id, id),
            filter,
            isNull(servicingNotifications.readAt)
          )
        );
      await appendEvent(
        tx,
        actor,
        before.tenantId,
        `notification:${id}`,
        "notification_read",
        "Owned internal notification marked as read."
      );
    }
    return { success: true as const };
  });
}
