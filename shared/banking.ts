import { z } from "zod";

export const credentialIds = [
  "hardware-key",
  "mobile-signer",
  "authenticator-otp",
] as const;
export const methodSchema = z.enum(credentialIds);
export type CredentialId = z.infer<typeof methodSchema>;
export type ExperienceMode = "sandbox" | "disconnected";
export type CaseStatus =
  | "review"
  | "awaiting_approval"
  | "approved"
  | "outcome_unknown"
  | "confirmed"
  | "cancelled"
  | "expired";
export type AttemptStatus =
  | "pending"
  | "accepted"
  | "superseded"
  | "expired"
  | "cancelled";
export type BankingScope = {
  tenantId: number;
  userId: number;
  personId: string;
};
export type Beneficiary = {
  id: string;
  name: string;
  bank: string;
  maskedAccount: string;
  initials: string;
};
export type Account = {
  id: string;
  name: string;
  maskedAccount: string;
  balanceMinor: string;
  currency: "NGN";
};
export type Credential = {
  id: CredentialId;
  label: string;
  description: string;
  transactionBound: boolean;
  phishingResistant: boolean;
  active: boolean;
  enrolled: boolean;
};
export type TransferEnvelope = {
  version: "1";
  currency: "NGN";
  tenantId: string;
  customerRef: string;
  sourceAccountId: string;
  sourceLabel: string;
  sourceMasked: string;
  beneficiaryId: string;
  beneficiaryName: string;
  beneficiaryBank: string;
  beneficiaryMasked: string;
  amountMinor: string;
  feeMinor: string;
  totalMinor: string;
  narration: string;
  timing: "now";
};
export type ApprovalAttempt = {
  id: string;
  personId: string;
  method: CredentialId;
  generation: number;
  challenge: string;
  envelopeDigest: string;
  expiresAt: number;
  status: AttemptStatus;
};
export type AcceptedApproval = {
  attemptId: string;
  personId: string;
  method: CredentialId;
  acceptedAt: number;
  expiresAt: number;
  envelopeDigest: string;
  proofRef: string;
};
export type ExecutionRecord = {
  id: string;
  status: "not_dispatched" | "outcome_unknown" | "confirmed";
  reference: string | null;
  dispatchedAt: number | null;
  confirmedAt: number | null;
};
export type CaseEvent = {
  id: string;
  type: string;
  at: number;
  actor: string;
  details: Record<string, string | number | boolean | null>;
};
export type ApprovalPolicy = {
  id: string;
  version: string;
  transactionBindingRequired: true;
  phishingResistanceRequired: true;
  requiredPeople: number;
  attemptTtlMs: number;
  evidenceTtlMs: number;
  caseTtlMs: number;
  maxSwitches: number;
  maxFailures: number;
  maxAmountMinor: string;
};
export type ApprovalCase = {
  id: string;
  tenantId: number;
  userId: number;
  personId: string;
  mode: ExperienceMode;
  status: CaseStatus;
  version: number;
  envelope: TransferEnvelope;
  envelopeDigest: string;
  policy: ApprovalPolicy;
  createdAt: number;
  expiresAt: number;
  switchCount: number;
  failureCount: number;
  attempts: ApprovalAttempt[];
  approvals: AcceptedApproval[];
  events: CaseEvent[];
  execution: ExecutionRecord;
};
export type PublicCase = Omit<ApprovalCase, "personId" | "events"> & {
  events: CaseEvent[];
};
export type InsightCard = {
  type:
    | "spending"
    | "activity"
    | "balance"
    | "bills"
    | "help"
    | "credit"
    | "security"
    | "clarification";
  title: string;
  summary: string;
  evidence: { label: string; value: string }[];
  limitations: string;
  nextAction: string;
  source: string;
};
export type IntentResult = {
  intent: "transfer" | "insight";
  message: string;
  advisoryOnly: true;
  transfer?: {
    amount: string;
    beneficiaryQuery: string;
    narration: string;
    candidates: Beneficiary[];
    unsupportedTiming: boolean;
  };
  card?: InsightCard;
};
export const prepareTransferSchema = z
  .object({
    sourceAccountId: z.string().min(1).max(80),
    beneficiaryId: z.string().min(1).max(80),
    amount: z
      .string()
      .regex(
        /^\d{1,10}(\.\d{1,2})?$/,
        "Enter an amount with at most two decimal places"
      ),
    narration: z.string().trim().max(120).default(""),
    idempotencyKey: z.string().uuid(),
  })
  .strict();
export const caseCommandSchema = z
  .object({
    caseId: z.string().uuid(),
    expectedVersion: z.number().int().positive(),
    idempotencyKey: z.string().uuid(),
  })
  .strict();
export type PrepareTransferInput = z.infer<typeof prepareTransferSchema>;
export type CaseCommand = z.infer<typeof caseCommandSchema>;
const MINOR_UNITS = /^(-?)(\d{1,100})$/;

/**
 * NGN from kobo, computed exactly: this renders the amount, fee and total a
 * customer confirms before signing, so it never passes through a float.
 * Text that is not whole kobo renders as unknown rather than as a number.
 */
export function formatMoney(minor: string, compact = false): string {
  const match = MINOR_UNITS.exec(typeof minor === "string" ? minor.trim() : "");
  if (!match) return "—";
  const [, sign, digits] = match;
  const hundred = BigInt(100);
  const kobo = BigInt(digits);
  // Compact shows whole naira, rounding half away from zero as Intl does.
  const naira =
    kobo / hundred +
    (compact && (kobo % hundred) * BigInt(2) >= hundred ? BigInt(1) : BigInt(0));
  const shown = compact ? naira : kobo;
  const negative = sign === "-" && shown !== BigInt(0);
  const grouped = naira.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = compact
    ? ""
    : `.${(kobo % hundred).toString().padStart(2, "0")}`;
  return `${negative ? "-" : ""}₦${grouped}${fraction}`;
}
export const statusLabels: Record<CaseStatus, string> = {
  review: "Ready for your review",
  awaiting_approval: "Awaiting your authorisation",
  approved: "Approval recorded",
  outcome_unknown: "Checking with the bank",
  confirmed: "Confirmed",
  cancelled: "Cancelled — nothing sent",
  expired: "Approval window expired",
};
