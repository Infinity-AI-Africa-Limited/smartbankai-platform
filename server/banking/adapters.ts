import { and, eq } from "drizzle-orm";
import { bankingSandboxReceipts } from "../../drizzle/schema";
import { getDb } from "../db";
import { domainHash, envelopeDigest } from "./audit";
import { requireSandbox } from "./policy";
import type { BankExecutor, HumanProofVerifier } from "./workflow";

/** This is deliberately NOT a cryptographic bank credential verifier. Never enabled in production. */
export const sandboxProofVerifier: HumanProofVerifier = {
  async verify(scope, state, attempt, proof) {
    requireSandbox();
    const valid =
      proof === `simulate:${attempt.challenge}` &&
      state.mode === "sandbox" &&
      state.personId === scope.personId;
    return {
      valid,
      personId: scope.personId,
      envelopeDigest: attempt.envelopeDigest,
      proofRef: domainHash("SmartBankAI/SandboxProof/v1", {
        case: state.id,
        attempt: attempt.id,
        digest: attempt.envelopeDigest,
        simulated: true,
      }),
    };
  },
};
/** A separate durable simulator receipt is the authority for a SIMULATED result only. */
export const sandboxExecutor: BankExecutor = {
  async submit(scope, state, lostResponse) {
    requireSandbox();
    if (
      state.mode !== "sandbox" ||
      state.execution.status !== "outcome_unknown" ||
      envelopeDigest(state.envelope) !== state.envelopeDigest
    )
      throw new Error("Invalid simulator dispatch");
    const db = await getDb();
    if (!db) throw new Error("Sandbox ledger unavailable");
    const receipt = {
      executionId: state.execution.id,
      tenantId: scope.tenantId,
      userId: scope.userId,
      envelopeDigest: state.envelopeDigest,
      reference: `SIM-${state.execution.id}`,
      confirmedAt: Date.now(),
    };
    await db
      .insert(bankingSandboxReceipts)
      .values(receipt)
      .onDuplicateKeyUpdate({ set: { executionId: receipt.executionId } });
    const result = await this.lookup(scope, state);
    if (lostResponse || !result)
      throw new Error("Simulator response unavailable");
    return result;
  },
  async recoverSandbox(scope, state) {
    requireSandbox();
    return this.submit(scope, state, false);
  },
  async lookup(scope, state) {
    requireSandbox();
    const db = await getDb();
    if (!db) throw new Error("Sandbox status lookup unavailable");
    const [receipt] = await db
      .select()
      .from(bankingSandboxReceipts)
      .where(
        and(
          eq(bankingSandboxReceipts.executionId, state.execution.id),
          eq(bankingSandboxReceipts.tenantId, scope.tenantId),
          eq(bankingSandboxReceipts.userId, scope.userId)
        )
      )
      .limit(1);
    if (!receipt) return null;
    if (receipt.envelopeDigest !== state.envelopeDigest)
      throw new Error("Simulator idempotency mismatch");
    return { reference: receipt.reference, confirmedAt: receipt.confirmedAt };
  },
};
