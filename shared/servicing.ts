import { z } from "zod";
import type { Account, Beneficiary } from "./banking";

/** Internal SQL prototype records, never bank commands or regulatory decisions. */
export const serviceKinds = [
  "support",
  "fraud_review",
  "aml_review",
  "credit_review",
  "report",
] as const;
export const serviceStatuses = [
  "open",
  "investigating",
  "escalated",
  "reviewed",
  "closed",
] as const;
export type ServiceKind = (typeof serviceKinds)[number];
export type ServiceStatus = (typeof serviceStatuses)[number];
export type ReportArtifact = {
  title: string;
  source: "sql_prototype";
  asOf: number;
  scopeTenantId: number;
  coverage: string;
  rows: Array<{
    reference: string;
    kind: ServiceKind;
    status: ServiceStatus;
    createdAt: number;
  }>;
  disclaimer: string;
  digest: string;
};
export type ServiceRequest = {
  id: string;
  reference: string;
  tenantId: number;
  customerUserId: number;
  kind: ServiceKind;
  subject: string;
  description: string;
  status: ServiceStatus;
  assignedToUserId: number | null;
  version: number;
  createdAt: number;
  updatedAt: number;
  linkedCaseId?: string;
  sampleEntryId?: string;
  artifact?: ReportArtifact;
};
export type ServiceEvent = {
  id: string;
  requestId: string;
  tenantId: number;
  actorUserId: number;
  action: string;
  message: string;
  createdAt: number;
};
export type Directory = {
  initialized: boolean;
  profile: {
    reference: string;
    displayName: string;
    identityStatus: "synthetic_not_verified";
  } | null;
  accounts: Account[];
  beneficiaries: Beneficiary[];
  drafts: Array<{
    id: string;
    name: string;
    bank: string;
    maskedAccount: string;
    verification: "unverified_draft";
  }>;
  source: "sql_prototype";
  asOf: number;
};
export type Notification = {
  id: string;
  title: string;
  body: string;
  requestId: string | null;
  readAt: number | null;
  createdAt: number;
};
export type PrototypeInvoice = {
  id: string;
  tenantId: number;
  period: string;
  amountMinor: string;
  currency: "NGN";
  status: "draft" | "issued" | "settled_sample" | "cancelled";
  version: number;
  createdAt: number;
  updatedAt: number;
};
export type ServicingSettings = {
  version: number;
  reviewThreshold: number;
  escalationThreshold: number;
  inAppEnabled: boolean;
  updatedAt: number;
  source: "sql_prototype";
};
export type ServicingContext = {
  user: {
    id: number;
    name: string | null;
    role: string;
    tenantId: number | null;
    isActive: boolean;
  };
  tenant: { id: number; name: string; status: string } | null;
  capabilities: Array<{ name: string; status: string; reason: string }>;
  source: "sql_prototype";
  asOf: number;
};

const tenantId = z.number().int().min(0).max(2147483647);
const version = z.number().int().min(0).max(2147483646);
const key = z.string().uuid();
const id = z.string().uuid();
// Bounded accidental-disclosure heuristics, not a guarantee of PII-free text.
// Bare labels only count with value-like tokens, so normal token/password
// explanations remain usable. Explicit assignment also catches word passwords.
function hasCredentialDisclosure(value: string) {
  const masked = /^(?:(?:[\u2022*]{2,}|[xX]{3,})(?:[\d\u2022*xX.-]{0,32})|\[redacted\]|<redacted>|masked|redacted)[.,;!?]?$/i;
  const explanation = /^(?:not|never|hidden|masked|redacted|unavailable|required|optional|expired|invalid|incorrect|missing|disabled|enabled|reset|change|changed|resetting|changing|protected|secure|private|confidential|sensitive|secret|value|example|examplevalue|placeholder|authentication|authorization|verification|used|needed|provided|supported|unsupported|accepted|rejected|a|an|the|for|to|in|on|are|was|be|cannot|must|should|can|will|does|has|tokens?|credentials?)[.,;!?]?$/i;
  const labels = /\b(password|passcode|otp|pin|secret|api[_ -]?key|token)\b[ \t]{0,16}(?:(:|=|is\b)[ \t]{0,16})?([^\s]{1,128})/gi;
  for (const match of value.matchAll(labels)) {
    const candidate = match[3];
    if (masked.test(candidate)) continue;
    if (match[2] === ":" || match[2] === "=") return true;
    if (explanation.test(candidate)) continue;
    if ((match[2] && match[1].toLowerCase() !== "token") || /[\d_+/=]/.test(candidate)) return true;
  }
  const bearer = /\bbearer[ \t]{1,16}([^\s]{1,128})/gi;
  for (const match of value.matchAll(bearer))
    if (!masked.test(match[1]) && !explanation.test(match[1])) return true;
  return false;
}
export const safeServiceText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine(
      value => value.length <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value),
      "Control characters are not permitted."
    )
    .refine(
      value => value.length <= max && !/\d(?:[\s.-]{0,3}\d){9,18}/.test(value),
      "Use masked references, not full financial or identity numbers."
    )
    .refine(
      value => value.length <= max && !hasCredentialDisclosure(value),
      "Do not include credentials."
    )
    .refine(
      value => value.length <= max && !/[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}/i.test(value),
      "Do not include personal email addresses."
    );
export const tenantSelectionSchema = z
  .object({ tenantId: tenantId.optional() })
  .strict();
export const requestListSchema = tenantSelectionSchema
  .extend({
    audience: z.literal("customer").optional(),
    kind: z.enum(serviceKinds).optional(),
    status: z.enum(serviceStatuses).optional(),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).max(10000).default(0),
  })
  .strict();
export const requestCreateSchema = tenantSelectionSchema
  .extend({
    audience: z.literal("customer").optional(),
    kind: z.enum(serviceKinds),
    subject: safeServiceText(3, 120),
    description: safeServiceText(5, 2000),
    linkedCaseId: id.optional(),
    sampleEntryId: z
      .string()
      .regex(/^sample-[1-6]$/)
      .optional(),
    idempotencyKey: key,
  })
  .strict();
export const requestActions = [
  "assign_to_me",
  "investigate",
  "escalate",
  "review",
  "close",
  "reply",
] as const;
export type RequestAction = (typeof requestActions)[number];
export const requestUpdateSchema = z
  .object({
    id,
    audience: z.literal("customer").optional(),
    expectedVersion: version.min(1),
    idempotencyKey: key,
    action: z.enum(requestActions),
    message: safeServiceText(5, 1000),
  })
  .strict();
export const requestIdSchema = z.object({ id }).strict();
export const requestReadSchema = requestIdSchema.extend({ audience: z.literal("customer").optional() }).strict();
/** Omitted input preserves the existing staff/owner recipient inbox. */
export const notificationListSchema = z
  .object({ audience: z.literal("customer").optional() })
  .strict()
  .optional();
export const notificationReadSchema = requestIdSchema
  .extend({ audience: z.literal("customer").optional() })
  .strict();
export type NotificationListInput = z.infer<typeof notificationListSchema>;
export type NotificationReadInput = z.infer<typeof notificationReadSchema>;
export const beneficiaryDraftSchema = z
  .object({
    name: safeServiceText(2, 80),
    bank: safeServiceText(2, 80),
    accountSuffix: z.string().regex(/^\d{4}$/),
  })
  .strict();
export const settingsSaveSchema = tenantSelectionSchema
  .extend({
    expectedVersion: version,
    reviewThreshold: z.number().int().min(0).max(100),
    escalationThreshold: z.number().int().min(0).max(100),
    inAppEnabled: z.boolean(),
    reason: safeServiceText(5, 500),
    idempotencyKey: key,
  })
  .strict()
  .refine(value => value.reviewThreshold <= value.escalationThreshold, {
    message: "Review threshold must not exceed escalation threshold.",
    path: ["escalationThreshold"],
  });
export const auditListSchema = tenantSelectionSchema
  .extend({
    query: safeServiceText(0, 80).optional(),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).max(10000).default(0),
  })
  .strict();
export const invoiceCreateSchema = z
  .object({
    tenantId: tenantId.min(1),
    period: z.string().regex(/^(?:20\d{2})-(?:0[1-9]|1[0-2])$/),
    amount: z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/),
    idempotencyKey: key,
  })
  .strict();
export const invoiceTransitionSchema = z
  .object({
    id,
    expectedVersion: version.min(1),
    action: z.enum(["issue", "cancel", "settle_sample"]),
    reason: safeServiceText(5, 500),
    idempotencyKey: key,
  })
  .strict();
export type RequestListInput = z.infer<typeof requestListSchema>;
export type RequestCreateInput = z.infer<typeof requestCreateSchema>;
export type RequestUpdateInput = z.infer<typeof requestUpdateSchema>;
export type SettingsSaveInput = z.infer<typeof settingsSaveSchema>;
export type InvoiceCreateInput = z.infer<typeof invoiceCreateSchema>;
export type InvoiceTransitionInput = z.infer<typeof invoiceTransitionSchema>;
