import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { User } from "../../drizzle/schema";
import type {
  PrototypeInvoice,
  RequestAction,
  ServiceRequest,
  ServiceStatus,
} from "../../shared/servicing";
import { bankingScope } from "../banking/policy";

export type Actor = Pick<
  User,
  "id" | "role" | "tenantId" | "isActive" | "name"
>;
export function fail(
  code:
    | "FORBIDDEN"
    | "BAD_REQUEST"
    | "CONFLICT"
    | "NOT_FOUND"
    | "PRECONDITION_FAILED",
  message: string
): never {
  throw new TRPCError({ code, message });
}
export function active(actor: Actor) {
  if (!actor.isActive) fail("FORBIDDEN", "This profile is inactive.");
}
export function owner(actor: Actor) {
  active(actor);
  if (!isOwner(actor)) fail("FORBIDDEN", "Platform owner access is required.");
}
export const isOwner = (actor: Actor) =>
  actor.role === "platform_owner" || actor.role === "admin";
export const isStaff = (actor: Actor) =>
  isOwner(actor) || actor.role === "tenant_admin" || actor.role === "analyst";
export function staffTenant(
  actor: Actor,
  requested?: number,
  requireSelection = false
): number | undefined {
  active(actor);
  if (!isStaff(actor)) fail("FORBIDDEN", "Staff access is required.");
  if (isOwner(actor)) {
    if (requireSelection && requested === undefined)
      fail("BAD_REQUEST", "Select a tenant explicitly.");
    if (requested === 0) fail("BAD_REQUEST", "Select an existing tenant.");
    return requested;
  }
  if (
    !actor.tenantId ||
    (requested !== undefined && requested !== actor.tenantId)
  )
    fail("FORBIDDEN", "This tenant is outside your scope.");
  return actor.tenantId;
}
export function customerTenant(actor: Actor) {
  active(actor);
  return bankingScope(actor as User).tenantId;
}
/** Scope validation accompanies the persisted tenant lifecycle check. */
export function assertTenantScope(actor: Actor, tenantId: number | undefined) {
  active(actor);
  if (tenantId === 0) {
    if (!isOwner(actor) || customerTenant(actor) !== 0)
      fail("FORBIDDEN", "This tenant is outside your scope.");
    return;
  }
  if (isOwner(actor)) return;
  if (!actor.tenantId || tenantId !== actor.tenantId)
    fail("FORBIDDEN", "This tenant is outside your scope.");
}
export function requestScope(
  actor: Actor,
  requested?: number
): number | undefined {
  if (isStaff(actor)) return staffTenant(actor, requested);
  const own = customerTenant(actor);
  if (requested !== undefined && requested !== own)
    fail("FORBIDDEN", "This tenant is outside your scope.");
  return own;
}
export function canReadRequest(actor: Actor, row: ServiceRequest) {
  active(actor);
  if (isOwner(actor)) return;
  if (isStaff(actor)) {
    if (staffTenant(actor) !== row.tenantId)
      fail("NOT_FOUND", "Internal request not found.");
    return;
  }
  if (
    row.tenantId !== customerTenant(actor) ||
    row.customerUserId !== actor.id ||
    row.kind !== "support"
  )
    fail("NOT_FOUND", "Internal request not found.");
}
export function requireManager(actor: Actor) {
  active(actor);
  if (!isOwner(actor) && actor.role !== "tenant_admin")
    fail("FORBIDDEN", "Tenant administrator or owner access is required.");
}
export function nextRequestStatus(
  actor: Actor,
  row: ServiceRequest,
  action: RequestAction
): ServiceStatus {
  canReadRequest(actor, row);
  if (!isStaff(actor) && (row.kind !== "support" || action !== "reply"))
    fail("FORBIDDEN", "Customers may only reply to their own support threads.");
  if (action === "review" || action === "close") requireManager(actor);
  if (row.status === "closed")
    fail("CONFLICT", "This internal request is closed.");
  if (action === "reply") return row.status;
  if (action === "assign_to_me") {
    if (row.assignedToUserId !== null && row.assignedToUserId !== actor.id)
      fail("CONFLICT", "This request is already assigned.");
    return row.status;
  }
  const allowed: Record<string, ServiceStatus[]> = {
    investigate: ["open", "escalated"],
    escalate: ["open", "investigating"],
    review: ["open", "investigating", "escalated"],
    close: ["reviewed"],
  };
  if (!allowed[action]?.includes(row.status))
    fail("CONFLICT", "That internal request transition is not permitted.");
  return (
    {
      investigate: "investigating",
      escalate: "escalated",
      review: "reviewed",
      close: "closed",
    } as const
  )[action];
}
export function nextInvoiceStatus(
  status: PrototypeInvoice["status"],
  action: "issue" | "cancel" | "settle_sample"
): PrototypeInvoice["status"] {
  if (action === "issue" && status === "draft") return "issued";
  if (action === "settle_sample" && status === "issued")
    return "settled_sample";
  if (action === "cancel" && (status === "draft" || status === "issued"))
    return "cancelled";
  return fail(
    "CONFLICT",
    "That prototype invoice transition is not permitted."
  );
}
export function exactInvoiceMinor(amount: string): string {
  if (!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(amount))
    fail(
      "BAD_REQUEST",
      "Use a bounded NGN amount with at most two decimal places."
    );
  const [whole, fraction = ""] = amount.split(".");
  const minor = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  if (minor <= BigInt(0))
    fail("BAD_REQUEST", "The amount must be greater than zero.");
  return String(minor);
}
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter(k => record[k] !== undefined)
    .sort()
    .map(k => `${JSON.stringify(k)}:${canonical(record[k])}`)
    .join(",")}}`;
}
export const digest = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");
export function assertReplay(expected: string, actual: string) {
  if (expected !== actual)
    fail(
      "CONFLICT",
      "This idempotency key was already used with different input."
    );
}
export function assertVersion(actual: number, expected: number) {
  if (actual !== expected)
    fail("CONFLICT", "This record changed. Reload before trying again.");
}
