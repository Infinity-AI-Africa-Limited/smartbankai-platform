import { describe, expect, it } from "vitest";
import {
  approvalStep,
  initialSigningMethod,
  signingAvailability,
} from "../../shared/signing-guidance";
import type { CredentialId } from "../../shared/banking";
const credentials = [
  { id: "hardware-key" as const, eligibility: { allowed: true } },
  { id: "mobile-signer" as const, eligibility: { allowed: true } },
  { id: "authenticator-otp" as const, eligibility: { allowed: false } },
];
const base = {
  status: "awaiting_approval" as const,
  caseExpiresAt: 3000,
  attemptExpiresAt: 2000,
  attemptStatus: "pending" as const,
  activeMethod: "hardware-key" as const,
  selectedMethod: "mobile-signer" as CredentialId,
  selectedAllowed: true,
  switchCount: 0,
  maxSwitches: 2,
  failureCount: 0,
  maxFailures: 3,
};
describe("guided signing state", () => {
  it("reopens on the actual mobile attempt", () => {
    expect(
      initialSigningMethod([{ method: "mobile-signer" }], credentials)
    ).toBe("mobile-signer");
  });
  it("chooses the first eligible signer, never a login OTP", () => {
    expect(initialSigningMethod([], credentials.slice(1))).toBe(
      "mobile-signer"
    );
    expect(
      initialSigningMethod(
        [],
        [{ id: "authenticator-otp", eligibility: { allowed: true } }]
      )
    ).toBeUndefined();
    expect(initialSigningMethod([], [])).toBeUndefined();
  });
  it("maps review, authorisation, confirmation and unknown outcomes honestly", () => {
    expect(approvalStep("review", false).number).toBe(1);
    expect(approvalStep("awaiting_approval", false).number).toBe(3);
    expect(approvalStep("approved", false).number).toBe(4);
    expect(approvalStep("outcome_unknown", false).title).toContain(
      "existing outcome"
    );
    expect(approvalStep("awaiting_approval", true).title).toContain("expired");
  });
  it("allows explicit eligible fallback in either direction", () => {
    expect(signingAvailability(base, 1000)).toMatchObject({
      canAuthorise: true,
      canReplace: true,
    });
    expect(
      signingAvailability(
        {
          ...base,
          activeMethod: "mobile-signer",
          selectedMethod: "hardware-key",
        },
        1000
      ).canReplace
    ).toBe(true);
  });
  it("rejects a no-op replacement while the original challenge is current", () => {
    expect(
      signingAvailability({ ...base, selectedMethod: "hardware-key" }, 1000)
        .canReplace
    ).toBe(false);
  });
  it("allows a fresh same-method attempt only after challenge expiry, never case expiry", () => {
    expect(
      signingAvailability({ ...base, selectedMethod: "hardware-key" }, 2000)
    ).toMatchObject({ canAuthorise: false, canReplace: true });
    expect(signingAvailability(base, 3000)).toMatchObject({
      canAuthorise: false,
      canReplace: false,
    });
  });
  it("does not allow OTP or unenrolled/ineligible replacement", () => {
    expect(
      signingAvailability(
        { ...base, selectedMethod: "authenticator-otp", selectedAllowed: true },
        1000
      ).canReplace
    ).toBe(false);
    expect(
      signingAvailability({ ...base, selectedAllowed: false }, 1000).canReplace
    ).toBe(false);
  });
  it("honours visible failure/switch budgets", () => {
    expect(
      signingAvailability({ ...base, switchCount: 2 }, 1000).replacementReason
    ).toContain("limit");
    expect(
      signingAvailability({ ...base, failureCount: 3 }, 1000)
    ).toMatchObject({ canAuthorise: false, canReplace: false });
  });
  it("cannot replace an accepted attempt or an approved/unknown case", () => {
    expect(
      signingAvailability({ ...base, attemptStatus: "accepted" }, 1000)
        .canReplace
    ).toBe(false);
    expect(
      signingAvailability({ ...base, status: "approved" }, 1000).canReplace
    ).toBe(false);
    expect(
      signingAvailability({ ...base, status: "outcome_unknown" }, 1000)
    ).toMatchObject({ canAuthorise: false, canReplace: false });
  });
});
