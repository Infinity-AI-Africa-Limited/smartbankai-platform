import type { Account, TransferEnvelope } from "./banking";
import { beneficiaryDraftSchema, safeServiceText } from "./servicing";

export const CUSTOMER_VIEWS = {
  dashboard: "Home",
  home: "Home",
  login: "Sign in",
  assistant: "Ask SmartBank",
  transfer: "Prepare transfer",
  review: "Transfer review",
  transactions: "Activity",
  statements: "Sample reports",
  help: "Help",
  services: "Services",
  accounts: "Sample accounts",
  profile: "Preview profile",
  settings: "Display and privacy",
  beneficiaries: "Beneficiaries",
  payments: "Prepare sample bill",
  cards: "Sample card",
  loans: "Affordability explainer",
  savings: "Savings plan",
  support: "Prototype support",
  notifications: "Your inbox",
} as const;
export type CustomerView = keyof typeof CUSTOMER_VIEWS;
export const SERVICE_VIEWS = [
  "services",
  "accounts",
  "profile",
  "settings",
  "beneficiaries",
  "payments",
  "cards",
  "loans",
  "savings",
  "support",
  "notifications",
] as const;
export function customerRoute(path: string) {
  const parts = path.split("?")[0].replace(/\/$/, "").split("/");
  const prefix = parts[1] === "app" ? "/app" : "/banking";
  const candidate = parts[2] || (prefix === "/app" ? "home" : "dashboard");
  const validReview =
    candidate !== "review" ||
    (parts.length === 4 &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        parts[3]
      ));
  const known =
    Object.hasOwn(CUSTOMER_VIEWS, candidate) &&
    validReview &&
    (candidate === "review" || parts.length <= 3);
  const view = known ? (candidate as CustomerView) : null;
  return {
    prefix,
    view,
    title: view ? CUSTOMER_VIEWS[view] : "Page not found",
    caseId: view === "review" ? parts[3] : undefined,
  };
}
/** Exact bounded NGN conversion. Never accepts signs, exponent syntax or floating-point money. */
export function customerMinor(value: string, allowZero = false): bigint {
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value))
    throw new Error(
      "Use a Naira amount with at most two decimal places (maximum ₦999,999,999.99)."
    );
  const [major, fraction = ""] = value.split(".");
  const result = BigInt(major) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  if (!allowZero && result === BigInt(0))
    throw new Error("Enter an amount greater than zero.");
  return result;
}
function civilDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("Choose a complete calendar date.");
  const time = Date.parse(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== value
  )
    throw new Error("Choose a valid calendar date.");
  return time / 86_400_000;
}
export function savingsPlan(
  target: string,
  saved: string,
  targetDate: string,
  asOf: string
) {
  const targetMinor = customerMinor(target);
  const savedMinor = customerMinor(saved, true);
  const days = civilDay(targetDate) - civilDay(asOf);
  if (days < 1 || days > 3660)
    throw new Error(
      "Choose a future date within ten years of the displayed as-of date."
    );
  const remaining =
    targetMinor > savedMinor ? targetMinor - savedMinor : BigInt(0);
  const weeks = BigInt(Math.ceil(days / 7));
  return {
    targetMinor: String(targetMinor),
    savedMinor: String(savedMinor),
    remainingMinor: String(remaining),
    weeks: Number(weeks),
    weeklyMinor: String((remaining + weeks - BigInt(1)) / weeks),
    days,
    asOf,
    targetDate,
  };
}
export function affordability(
  income: string,
  commitments: string,
  proposed: string
) {
  const incoming = customerMinor(income);
  const committed = customerMinor(commitments, true);
  const repayment = customerMinor(proposed);
  const residual = incoming - committed - repayment;
  return {
    incomeMinor: String(incoming),
    commitmentsMinor: String(committed),
    repaymentMinor: String(repayment),
    residualMinor: String(residual),
    shortfall: residual < BigInt(0),
    committedBasisPoints: String(
      ((committed + repayment) * BigInt(10000)) / incoming
    ),
  };
}
export const SAMPLE_BILL_AS_OF = "2026-12-10";
export const CUSTOMER_BILLS = [
  {
    id: "electricity",
    name: "Electricity",
    reference: "ELEC-0012",
    maskedReference: "••••0012",
    amountMinor: "1500000",
    feeMinor: "10000",
    due: "2026-12-12",
  },
  {
    id: "internet",
    name: "Internet subscription",
    reference: "NET-0014",
    maskedReference: "••••0014",
    amountMinor: "2500000",
    feeMinor: "0",
    due: "2026-12-14",
  },
] as const;
export function billReview(
  billId: string,
  reference: string,
  sourceId: string,
  accounts: Account[]
) {
  const bill = CUSTOMER_BILLS.find(item => item.id === billId);
  if (!bill || reference !== bill.reference)
    throw new Error(
      "The synthetic reference does not match this sample bill. Use the displayed demonstration reference; no bank name enquiry is available."
    );
  const account = accounts.find(item => item.id === sourceId);
  if (!account) throw new Error("Choose an available sample funding account.");
  return {
    bill,
    account,
    totalMinor: String(BigInt(bill.amountMinor) + BigInt(bill.feeMinor)),
    timing: "Immediate, if a bank authorises it; not scheduled",
  };
}
/** Derived from already-reviewed structured fields; no raw request storage or canonical envelope changes. */
export function recognizedTransfer(envelope: TransferEnvelope) {
  const [major, fraction] = [
    BigInt(envelope.amountMinor) / BigInt(100),
    (BigInt(envelope.amountMinor) % BigInt(100)).toString().padStart(2, "0"),
  ];
  return `Prepare an immediate NGN ${major}.${fraction} transfer to ${envelope.beneficiaryName} (${envelope.beneficiaryBank}, ${envelope.beneficiaryMasked}) from ${envelope.sourceLabel} ${envelope.sourceMasked}. Purpose: ${envelope.narration || "not provided"}.`;
}
export function beneficiaryDraft(
  name: string,
  bank: string,
  accountSuffix: string
) {
  const result = beneficiaryDraftSchema.safeParse({
    name,
    bank,
    accountSuffix,
  });
  if (!result.success)
    throw new Error(
      "Enter a name and bank of 2–80 characters each, and exactly four account-ending digits. Remove personal identifiers, email addresses, controls and secret values; this is not name verification."
    );
  return result.data;
}
export function supportDraft(subject: string, description: string) {
  const cleanSubject = subject.trim();
  const cleanDescription = description.trim();
  if (
    cleanSubject.length < 5 ||
    cleanSubject.length > 100 ||
    cleanDescription.length < 10 ||
    cleanDescription.length > 1000
  )
    throw new Error(
      "Use a subject of 5–100 characters and a description of 10–1,000 characters."
    );
  if (
    !safeServiceText(5, 100).safeParse(cleanSubject).success ||
    !safeServiceText(10, 1000).safeParse(cleanDescription).success ||
    /\b\d{8,}\b|\bseed\s*[:=]\s*\S+/i.test(
      `${cleanSubject} ${cleanDescription}`
    )
  )
    throw new Error(
      "Remove full identifiers, email addresses, controls and secret values. Use the linked sample or case reference instead."
    );
  return { subject: cleanSubject, description: cleanDescription };
}
export const CUSTOMER_GUIDANCE = {
  version: "Customer experience guidance v2",
  reviewed: "2026-12-10",
  source: "Internal prototype guidance, not bank policy or regulatory advice",
};
