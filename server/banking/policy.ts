import { TRPCError } from "@trpc/server";
import type { User } from "../../drizzle/schema";
import type {
  Account,
  ApprovalPolicy,
  BankingScope,
  Beneficiary,
  Credential,
  ExperienceMode,
} from "../../shared/banking";

export function experienceMode(): ExperienceMode {
  // Production never inherits the development fixture adapter implicitly.
  return process.env.NODE_ENV !== "production" &&
    process.env.SMARTBANK_EXPERIENCE_MODE !== "disconnected"
    ? "sandbox"
    : "disconnected";
}
export function bankingScope(user: User): BankingScope {
  if (!user.isActive)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This banking profile is inactive.",
    });
  const supportSandbox =
    experienceMode() === "sandbox" &&
    ["platform_owner", "admin"].includes(user.role);
  if (!user.tenantId && !supportSandbox)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "A bank-linked customer profile is required. Contact your bank.",
    });
  return {
    tenantId: user.tenantId ?? 0,
    userId: user.id,
    personId: `person:${user.id}`,
  };
}
export function requireOperations(user: User): BankingScope {
  if (
    !["platform_owner", "admin", "tenant_admin", "analyst"].includes(user.role)
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Bank operations access is required.",
    });
  return bankingScope(user);
}
export function requireSandbox() {
  if (experienceMode() !== "sandbox")
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "The bank account and authorisation adapters are not connected. No transaction has been sent.",
    });
}
export const SANDBOX_ACCOUNTS: Account[] = [
  {
    id: "everyday",
    name: "Everyday account",
    maskedAccount: "•••• 7651",
    balanceMinor: "284765045",
    currency: "NGN",
  },
  {
    id: "savings",
    name: "Savings account",
    maskedAccount: "•••• 3280",
    balanceMinor: "125000000",
    currency: "NGN",
  },
];
export const SANDBOX_BENEFICIARIES: Beneficiary[] = [
  {
    id: "ada-obi",
    name: "Ada Obi",
    bank: "Access Bank",
    maskedAccount: "•••• 6789",
    initials: "AO",
  },
  {
    id: "ada-eze",
    name: "Ada Eze",
    bank: "Zenith Bank",
    maskedAccount: "•••• 4312",
    initials: "AE",
  },
  {
    id: "emeka",
    name: "Emeka Okafor",
    bank: "GTBank",
    maskedAccount: "•••• 0921",
    initials: "EO",
  },
  {
    id: "fatima",
    name: "Fatima Bello",
    bank: "UBA",
    maskedAccount: "•••• 2100",
    initials: "FB",
  },
];
export const SANDBOX_CREDENTIALS: Credential[] = [
  {
    id: "hardware-key",
    label: "Hardware security key",
    description: "Enrolled signing key · user verification",
    transactionBound: true,
    phishingResistant: true,
    active: true,
    enrolled: true,
  },
  {
    id: "mobile-signer",
    label: "SmartBank mobile signer",
    description: "Enrolled device key · transaction-bound approval",
    transactionBound: true,
    phishingResistant: true,
    active: true,
    enrolled: true,
  },
  {
    id: "authenticator-otp",
    label: "Authenticator code",
    description: "Available for login, not eligible for this signing policy",
    transactionBound: false,
    phishingResistant: false,
    active: true,
    enrolled: true,
  },
];
export const DEFAULT_POLICY: ApprovalPolicy = {
  id: "personal-payment-signing",
  version: "1",
  transactionBindingRequired: true,
  phishingResistanceRequired: true,
  requiredPeople: 1,
  attemptTtlMs: 120_000,
  evidenceTtlMs: 300_000,
  caseTtlMs: 900_000,
  maxSwitches: 3,
  maxFailures: 5,
  maxAmountMinor: "50000000",
};
export function credentialEligibility(
  credential: Credential | undefined,
  policy: ApprovalPolicy
) {
  if (!credential?.enrolled || !credential.active)
    return { allowed: false, reason: "CREDENTIAL_NOT_ELIGIBLE" };
  if (policy.transactionBindingRequired && !credential.transactionBound)
    return { allowed: false, reason: "TRANSACTION_SIGNATURE_REQUIRED" };
  if (policy.phishingResistanceRequired && !credential.phishingResistant)
    return { allowed: false, reason: "PHISHING_RESISTANCE_REQUIRED" };
  return { allowed: true, reason: "PROOF_PROFILE_SATISFIED" };
}
export function amountToMinor(input: string): bigint {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(input))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Use a valid amount with at most two decimal places.",
    });
  const [whole, fraction = ""] = input.split(".");
  const result = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  if (result <= BigInt(0))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "The amount must be greater than zero.",
    });
  return result;
}
