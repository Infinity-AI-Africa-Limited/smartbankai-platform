import { safeServiceText, type PrototypeInvoice } from "@shared/servicing";

export type OwnerIdentity =
  | { role: string; isActive: boolean }
  | null
  | undefined;

export function canUseOwnerWorkspace(user: OwnerIdentity): boolean {
  return Boolean(
    user?.isActive && (user.role === "platform_owner" || user.role === "admin")
  );
}

export function parseTenantSelection(
  value: string | null | undefined
): number | undefined {
  if (!value || !/^[1-9]\d*$/.test(value)) return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) && id <= 2147483647 ? id : undefined;
}

export function scopedHref(path: string, tenantId?: number): string {
  if (!tenantId || !Number.isSafeInteger(tenantId) || tenantId < 1) return path;
  const [base, hash] = path.split("#", 2);
  return `${base}${base.includes("?") ? "&" : "?"}tenantId=${tenantId}${hash ? `#${hash}` : ""}`;
}

export function formatMinor(amountMinor: string): string {
  if (!/^\d+$/.test(amountMinor)) throw new Error("Invalid exact minor amount");
  const value = BigInt(amountMinor);
  const whole = (value / BigInt(100))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `NGN ${whole}.${(value % BigInt(100)).toString().padStart(2, "0")}`;
}

export function validMajorAmount(value: string): boolean {
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value)) return false;
  const [whole, fraction = ""] = value.split(".");
  return (
    BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0")) > BigInt(0)
  );
}

export type InvoiceRow = PrototypeInvoice;
export type InvoiceAction = "issue" | "cancel" | "settle_sample";
export function invoiceActions(status: InvoiceRow["status"]): InvoiceAction[] {
  if (status === "draft") return ["issue", "cancel"];
  if (status === "issued") return ["settle_sample", "cancel"];
  return [];
}
const ownerReasonSchema = safeServiceText(8, 500);
export function validateOwnerReason(reason: string) {
  return ownerReasonSchema.safeParse(reason);
}
export function ownerReasonError(reason: string): string | undefined {
  const result = validateOwnerReason(reason);
  if (result.success) return undefined;
  const issue = result.error.issues[0];
  return issue.code === "too_small" || issue.code === "too_big"
    ? "Use an audit reason from 8–500 characters."
    : issue.message.slice(0, 160);
}
export function validReason(reason: string): boolean {
  return validateOwnerReason(reason).success;
}

export function isoDate(
  value: Date | number | string | null | undefined
): string {
  if (value == null) return "Not recorded";
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : "Unavailable";
}

export function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  text = text.replace(/\u0000/g, "");
  if (/^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text))
    text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
export function csv(
  columns: readonly string[],
  rows: readonly (readonly unknown[])[]
): string {
  return (
    [columns, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
export function invoiceCsv(rows: readonly InvoiceRow[]): string {
  return csv(
    [
      "source",
      "invoice_id",
      "tenant_id",
      "period",
      "amount_minor",
      "currency",
      "status",
      "version",
      "created_at_utc",
      "updated_at_utc",
    ],
    rows.map(row => [
      "sql_prototype_not_revenue",
      row.id,
      row.tenantId,
      row.period,
      row.amountMinor,
      row.currency,
      row.status,
      row.version,
      isoDate(row.createdAt),
      isoDate(row.updatedAt),
    ])
  );
}
export type AuditRow = {
  id: string | number;
  action: string;
  createdAt: Date | number | string;
  tenantId?: number | null;
  userId?: number | null;
  resource?: string | null;
  resourceId?: string | null;
};
export type EventRow = {
  id: string;
  action: string;
  createdAt: number;
  tenantId: number;
  actorUserId: number;
  requestId: string;
};
export type OwnerDestination = { href?: string; label: string };
type RequestReference = {
  id: string;
  tenantId: number;
  kind?: string;
  customerUserId?: number;
};
type RequestViewer =
  | { id: number; tenantId: number | null; role: string; isActive: boolean }
  | null
  | undefined;

export function ownerRequestDestination(
  request: RequestReference,
  viewer?: RequestViewer
): OwnerDestination {
  if (request.tenantId === 0) {
    // Event actors and notification recipients do not prove request ownership.
    const ownPreview =
      canUseOwnerWorkspace(viewer) &&
      viewer != null &&
      (viewer.tenantId === null || viewer.tenantId === 0) &&
      request.kind === "support" &&
      request.customerUserId === viewer.id;
    return ownPreview
      ? {
          href: `/banking/support?requestId=${encodeURIComponent(request.id)}`,
          label:
            "Open owned customer-preview-only support (not a staff workflow)",
        }
      : {
          label:
            "Customer-preview-only support unavailable: ownership is unverified or not yours. No staff workflow for scope 0.",
        };
  }
  if (
    !Number.isSafeInteger(request.tenantId) ||
    request.tenantId < 1 ||
    request.tenantId > 2147483647
  )
    return {
      label: "Servicing destination unavailable: invalid tenant scope.",
    };
  return {
    href: scopedHref(
      `/tenant/workspace?tab=support&requestId=${encodeURIComponent(request.id)}`,
      request.tenantId
    ),
    label: "Open scoped servicing workspace",
  };
}

export function auditEventDestination(
  event: Pick<EventRow, "action" | "requestId" | "tenantId">
): OwnerDestination {
  if (event.action.startsWith("invoice_"))
    return {
      href: scopedHref("/billing", event.tenantId),
      label: "Open invoice ledger",
    };
  if (event.requestId.startsWith("settings:"))
    return {
      href: scopedHref("/settings", event.tenantId),
      label: "Open settings",
    };
  if (event.requestId.startsWith("notification:"))
    return { href: "/notifications", label: "Open recipient-only inbox" };
  if (event.requestId.startsWith("directory:"))
    return { label: "Owned directory metadata only" };
  return ownerRequestDestination({
    id: event.requestId,
    tenantId: event.tenantId,
  });
}
export function auditEventHref(
  event: Pick<EventRow, "action" | "requestId" | "tenantId">
): string | undefined {
  return auditEventDestination(event).href;
}
export function auditCsv(rows: readonly AuditRow[]): string {
  return csv(
    [
      "source",
      "event_id",
      "tenant_id",
      "actor_user_id",
      "action",
      "resource",
      "resource_id",
      "created_at_utc",
    ],
    rows.map(row => [
      "sql_general_audit_loaded_window",
      row.id,
      row.tenantId,
      row.userId,
      row.action,
      row.resource,
      row.resourceId,
      isoDate(row.createdAt),
    ])
  );
}
export function eventCsv(rows: readonly EventRow[]): string {
  return csv(
    [
      "source",
      "event_id",
      "tenant_id",
      "actor_user_id",
      "action",
      "request_id",
      "created_at_utc",
    ],
    rows.map(row => [
      "sql_prototype_servicing_page",
      row.id,
      row.tenantId,
      row.actorUserId,
      row.action,
      row.requestId,
      isoDate(row.createdAt),
    ])
  );
}
export function matchesAudit(
  row: Pick<AuditRow, "action" | "createdAt">,
  action: string,
  from: string,
  to: string
): boolean {
  const time = new Date(row.createdAt).valueOf();
  if (!Number.isFinite(time)) return false;
  const day = new Date(time).toISOString().slice(0, 10);
  return (
    (!action ||
      row.action.toLowerCase().includes(action.trim().toLowerCase())) &&
    (!from || day >= from) &&
    (!to || day <= to)
  );
}
export function downloadCsv(filename: string, contents: string): void {
  const blob = new Blob(["\uFEFF", contents], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function newCommandKey(prefix: string): string {
  // Prefix is a caller label only; the shared API accepts a UUID, not a prefixed key.
  void prefix;
  return crypto.randomUUID();
}
