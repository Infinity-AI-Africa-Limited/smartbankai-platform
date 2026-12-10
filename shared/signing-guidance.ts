import type { ApprovalAttempt, CaseStatus, CredentialId } from "./banking";

export type EligibleMethod = {
  id: CredentialId;
  eligibility: { allowed: boolean };
};
/** Reopening a case must show its actual attempt, not a hardware default. */
export function initialSigningMethod(
  attempts: Pick<ApprovalAttempt, "method">[],
  credentials: EligibleMethod[]
): CredentialId | undefined {
  return (
    attempts.at(-1)?.method ??
    credentials.find(c => c.eligibility.allowed && c.id !== "authenticator-otp")
      ?.id
  );
}
export function approvalStep(
  status: CaseStatus,
  expired: boolean
): { number: number; title: string } {
  if (expired || status === "expired")
    return { number: 5, title: "Approval window expired" };
  if (status === "review")
    return { number: 1, title: "Review the locked details" };
  if (status === "awaiting_approval")
    return { number: 3, title: "Authorise with your active credential" };
  if (status === "approved")
    return { number: 4, title: "Confirm the simulated transfer" };
  if (status === "outcome_unknown")
    return { number: 5, title: "Check the existing outcome" };
  return {
    number: 5,
    title:
      status === "confirmed" ? "Confirmed sandbox outcome" : "Case cancelled",
  };
}
export function signingAvailability(
  input: {
    status: CaseStatus;
    caseExpiresAt: number;
    attemptExpiresAt?: number;
    attemptStatus?: ApprovalAttempt["status"];
    activeMethod?: CredentialId;
    selectedMethod?: CredentialId;
    selectedAllowed: boolean;
    switchCount: number;
    maxSwitches: number;
    failureCount: number;
    maxFailures: number;
  },
  now: number
) {
  const expired = now >= input.caseExpiresAt;
  const attemptExpired =
    input.attemptExpiresAt !== undefined && now >= input.attemptExpiresAt;
  const locked = input.failureCount >= input.maxFailures;
  const canAuthorise =
    input.status === "awaiting_approval" &&
    !expired &&
    !attemptExpired &&
    !locked &&
    input.attemptStatus === "pending" &&
    input.activeMethod !== "authenticator-otp";
  let replacementReason = "";
  if (expired || input.status === "expired")
    replacementReason =
      "The case deadline has passed. Prepare a new review; switching cannot extend it.";
  else if (
    input.status !== "awaiting_approval" ||
    !["pending", "expired"].includes(input.attemptStatus ?? "")
  )
    replacementReason =
      "This attempt cannot be replaced. Refresh the authoritative case status.";
  else if (locked)
    replacementReason =
      "The authorisation failure limit is reached. Use your bank's verified recovery channel; switching does not reset failures.";
  else if (input.switchCount >= input.maxSwitches)
    replacementReason =
      "The replacement-challenge limit is reached. Do not keep retrying; use your bank's verified support channel.";
  else if (
    !input.selectedAllowed ||
    !input.selectedMethod ||
    input.selectedMethod === "authenticator-otp"
  )
    replacementReason =
      "Choose an eligible, already-enrolled signing credential. A login OTP cannot authorise this transfer.";
  else if (input.selectedMethod === input.activeMethod && !attemptExpired)
    replacementReason =
      "Choose a different credential before requesting a replacement, or use your current challenge.";
  return {
    canAuthorise,
    canReplace: replacementReason === "",
    replacementReason,
    attemptExpired,
  };
}
