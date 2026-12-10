import type {
  ReportArtifact,
  RequestAction,
  ServiceStatus,
} from "@shared/servicing";

type Actor =
  | { role: string; tenantId: number | null; isActive: boolean }
  | null
  | undefined;
export type TenantScope = {
  status:
    | "loading"
    | "unauthenticated"
    | "forbidden"
    | "selection_required"
    | "ready";
  tenantId?: number;
  isOwner: boolean;
  canManage: boolean;
};

export function resolveTenantScope(
  actor: Actor,
  selection: string | null,
  loading = false
): TenantScope {
  const base = { isOwner: false, canManage: false };
  if (loading) return { ...base, status: "loading" };
  if (!actor) return { ...base, status: "unauthenticated" };
  const isOwner = actor.role === "platform_owner" || actor.role === "admin";
  const flags = {
    isOwner,
    canManage: isOwner || actor.role === "tenant_admin",
  };
  if (
    !actor.isActive ||
    (!isOwner && !["tenant_admin", "analyst"].includes(actor.role))
  ) {
    return { ...base, status: "forbidden" };
  }
  const selected =
    selection !== null && /^[1-9]\d{0,9}$/.test(selection)
      ? Number(selection)
      : undefined;
  const valid = selected !== undefined && selected <= 2147483647;
  if (isOwner)
    return valid
      ? { ...flags, status: "ready", tenantId: selected }
      : { ...flags, status: "selection_required" };
  if (
    !actor.tenantId ||
    actor.tenantId < 1 ||
    (selection !== null && (!valid || selected !== actor.tenantId))
  ) {
    return { ...base, status: "forbidden" };
  }
  return { ...flags, status: "ready", tenantId: actor.tenantId };
}

export function allowedRequestActions(
  status: ServiceStatus,
  canManage: boolean
): RequestAction[] {
  if (status === "closed") return [];
  const actions: RequestAction[] = ["reply", "assign_to_me"];
  if (status === "open" || status === "escalated") actions.push("investigate");
  if (status === "open" || status === "investigating") actions.push("escalate");
  if (canManage && ["open", "investigating", "escalated"].includes(status))
    actions.push("review");
  if (canManage && status === "reviewed") actions.push("close");
  return actions;
}

export function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? "");
  const safe =
    /^[\s\u0000-\u0020\uFEFF]*[=+@-]/u.test(text) || /^[\t\r\n]/u.test(text)
      ? `'${text}`
      : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Only the server-provided report's permitted fields, never arbitrary URLs or raw requests. */
export function reportSnapshot(artifact: ReportArtifact, tenantId: number) {
  if (
    artifact.source !== "sql_prototype" ||
    artifact.scopeTenantId !== tenantId ||
    artifact.rows.length > 100
  ) {
    throw new Error("Report does not match the selected prototype scope.");
  }
  return {
    title: artifact.title,
    source: artifact.source,
    asOf: artifact.asOf,
    scopeTenantId: artifact.scopeTenantId,
    coverage: artifact.coverage,
    rows: artifact.rows.map(({ reference, kind, status, createdAt }) => ({
      reference,
      kind,
      status,
      createdAt,
    })),
    disclaimer: artifact.disclaimer,
    digest: artifact.digest,
  };
}

export function reportCsv(artifact: ReportArtifact, tenantId: number): string {
  const report = reportSnapshot(artifact, tenantId);
  return [
    ["Source", report.source],
    ["Tenant", report.scopeTenantId],
    ["Coverage", report.coverage],
    ["As of", new Date(report.asOf).toISOString()],
    ["Disclaimer", report.disclaimer],
    ["Digest", report.digest],
    ["Reference", "Kind", "Status", "Created at UTC"],
    ...report.rows.map(row => [
      row.reference,
      row.kind,
      row.status,
      new Date(row.createdAt).toISOString(),
    ]),
  ]
    .map(row => row.map(csvCell).join(","))
    .join("\r\n");
}

export function evidenceExport<
  T extends { state: { id: string }; witnessStatus: string },
>(snapshot: T, selectedCaseId: string) {
  if (
    snapshot.state.id !== selectedCaseId ||
    snapshot.witnessStatus !== "not_witnessed"
  ) {
    throw new Error(
      "Load the selected case's unwitnessed snapshot before downloading."
    );
  }
  return {
    format: "smartbank-local-evidence-v1",
    witnessStatus: "not_witnessed" as const,
    snapshot,
  };
}

export function maskIdentifier(value: string | null | undefined): string {
  if (!value) return "Not available";
  if (value.length <= 4) return "••••";
  return value.startsWith("••") || value.startsWith("****")
    ? value
    : `••••${value.slice(-4)}`;
}

export function displayDate(
  value: Date | number | string | null | undefined
): string {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "Not available" : date.toLocaleString();
}
