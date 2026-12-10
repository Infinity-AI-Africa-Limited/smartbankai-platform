import {
  policyDigest,
  attemptDigest,
  approvalDigest,
  approvalHasEvidence,
  verifyCaseProjection,
} from "./integrity";
import { randomBytes, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type {
  ApprovalCase,
  ApprovalAttempt,
  BankingScope,
  CaseCommand,
  CaseEvent,
  CredentialId,
  PrepareTransferInput,
} from "../../shared/banking";
import {
  domainHash,
  envelopeDigest,
  makeAudit,
  verifyAuditChain,
} from "./audit";
import {
  amountToMinor,
  credentialEligibility,
  DEFAULT_POLICY,
  SANDBOX_ACCOUNTS,
  SANDBOX_BENEFICIARIES,
  SANDBOX_CREDENTIALS,
} from "./policy";
import type {
  CommandResult,
  WorkflowStore,
  WorkflowTransaction,
} from "./store";

export interface HumanProofVerifier {
  verify(
    scope: BankingScope,
    state: ApprovalCase,
    attempt: ApprovalAttempt,
    proof: string
  ): Promise<{
    valid: boolean;
    personId: string;
    envelopeDigest: string;
    proofRef: string;
  }>;
}
export interface BankExecutor {
  submit(
    scope: BankingScope,
    state: ApprovalCase,
    simulateLostResponse: boolean
  ): Promise<{ reference: string; confirmedAt: number }>;
  recoverSandbox?(
    scope: BankingScope,
    state: ApprovalCase
  ): Promise<{ reference: string; confirmedAt: number }>;
  lookup(
    scope: BankingScope,
    state: ApprovalCase
  ): Promise<{ reference: string; confirmedAt: number } | null>;
}
const fail = (code: string, message: string): CommandResult => ({
  error: { code, message },
});
export class BankingWorkflow {
  constructor(
    readonly store: WorkflowStore,
    private readonly verifier: HumanProofVerifier,
    private readonly executor: BankExecutor,
    private readonly now = Date.now
  ) {}
  private event(
    state: ApprovalCase,
    scope: BankingScope,
    type: string,
    details: CaseEvent["details"] = {}
  ) {
    state.events.push({
      id: randomUUID(),
      type,
      at: this.now(),
      actor: scope.personId,
      details,
    });
  }
  private async persist(
    tx: WorkflowTransaction,
    scope: BankingScope,
    state: ApprovalCase,
    oldCount: number
  ) {
    if (!verifyCaseProjection(state))
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          "Case projection integrity verification failed. The operation has been held.",
      });
    const prior = await tx.evidence(state.id);
    if (!verifyAuditChain(prior).valid)
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          "Audit integrity verification failed. The operation has been held.",
      });
    for (let i = 0; i < prior.length; i++) {
      const expected = makeAudit(
        scope,
        state.id,
        state.events[i],
        i + 1,
        prior[i - 1]?.eventHash ?? null
      );
      if (expected.canonicalEvent !== prior[i].canonicalEvent)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "State and evidence disagree. The operation has been held.",
        });
    }
    let previous = prior[prior.length - 1]?.eventHash ?? null;
    const entries = state.events.slice(oldCount).map((e, i) => {
      const entry = makeAudit(scope, state.id, e, oldCount + i + 1, previous);
      previous = entry.eventHash;
      return entry;
    });
    if (prior.length !== oldCount)
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          "The evidence chain is incomplete. The operation has been held.",
      });
    await tx.save(state);
    await tx.append(entries, this.now());
  }
  private active(state: ApprovalCase) {
    return state.attempts.find(a => a.status === "pending");
  }
  private challenge(
    state: ApprovalCase,
    scope: BankingScope,
    method: CredentialId
  ): ApprovalAttempt {
    const attempt: ApprovalAttempt = {
      id: randomUUID(),
      personId: scope.personId,
      method,
      generation: state.attempts.length + 1,
      challenge: randomBytes(32).toString("base64url"),
      envelopeDigest: state.envelopeDigest,
      expiresAt: Math.min(
        this.now() + state.policy.attemptTtlMs,
        state.expiresAt
      ),
      status: "pending",
    };
    state.attempts.push(attempt);
    return attempt;
  }
  private eligibleEvidence(state: ApprovalCase) {
    return state.approvals.filter(
      e =>
        approvalHasEvidence(state, e) &&
        e.expiresAt > this.now() &&
        e.envelopeDigest === state.envelopeDigest &&
        credentialEligibility(
          SANDBOX_CREDENTIALS.find(c => c.id === e.method),
          state.policy
        ).allowed
    );
  }
  private async run(
    scope: BankingScope,
    operation: string,
    key: string,
    input: unknown,
    action: (tx: WorkflowTransaction) => Promise<CommandResult>
  ): Promise<{ state: ApprovalCase; replay: boolean }> {
    const fingerprint = domainHash("SmartBankAI/BankingCommand/v1", {
      operation,
      input,
    });
    const output = await this.store.transaction(scope, async tx => {
      const previous = await tx.command(key);
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          return {
            result: fail(
              "CONFLICT",
              "This request key was already used for different details."
            ),
            replay: true,
          };
        return { result: previous.result, replay: true };
      }
      const now = this.now();
      if (now - tx.windowStartedAt >= 60_000) {
        tx.windowStartedAt = now;
        tx.actionCount = 0;
      }
      tx.actionCount += 1;
      if (tx.actionCount > 40)
        return {
          result: fail(
            "TOO_MANY_REQUESTS",
            "Too many banking requests. Wait before trying again."
          ),
          replay: false,
        };
      const result = await action(tx);
      await tx.remember(key, fingerprint, result, now);
      return { result, replay: false };
    });
    if (output.result.error)
      throw new TRPCError({
        code: output.result.error.code as "CONFLICT",
        message: output.result.error.message,
      });
    const state = await this.store.read(scope, output.result.caseId!);
    if (!state)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Approval case not found.",
      });
    return { state, replay: output.replay };
  }
  async prepare(scope: BankingScope, input: PrepareTransferInput) {
    const { idempotencyKey, ...details } = input;
    return (
      await this.run(scope, "prepare", idempotencyKey, details, async tx => {
        const account = SANDBOX_ACCOUNTS.find(
          a => a.id === input.sourceAccountId
        );
        const beneficiary = SANDBOX_BENEFICIARIES.find(
          b => b.id === input.beneficiaryId
        );
        if (!account || !beneficiary)
          return fail(
            "BAD_REQUEST",
            "Select an available account and a verified saved beneficiary."
          );
        const amount = amountToMinor(input.amount);
        const fee = BigInt(5250);
        const total = amount + fee;
        if (amount > BigInt(DEFAULT_POLICY.maxAmountMinor))
          return fail(
            "BAD_REQUEST",
            "This amount exceeds the sandbox payment limit of ₦500,000."
          );
        if (total > BigInt(account.balanceMinor))
          return fail(
            "BAD_REQUEST",
            "The amount and fee exceed the available balance."
          );
        if (tx.failedProofs >= DEFAULT_POLICY.maxFailures)
          return fail(
            "TOO_MANY_REQUESTS",
            "Authorisation attempts are locked. Contact your bank's recovery team."
          );
        const envelope = {
          version: "1" as const,
          currency: "NGN" as const,
          tenantId: String(scope.tenantId),
          customerRef: scope.personId,
          sourceAccountId: account.id,
          sourceLabel: account.name,
          sourceMasked: account.maskedAccount,
          beneficiaryId: beneficiary.id,
          beneficiaryName: beneficiary.name,
          beneficiaryBank: beneficiary.bank,
          beneficiaryMasked: beneficiary.maskedAccount,
          amountMinor: String(amount),
          feeMinor: String(fee),
          totalMinor: String(total),
          narration: input.narration,
          timing: "now" as const,
        };
        const state: ApprovalCase = {
          id: randomUUID(),
          tenantId: scope.tenantId,
          userId: scope.userId,
          personId: scope.personId,
          mode: "sandbox",
          status: "review",
          version: 1,
          envelope,
          envelopeDigest: envelopeDigest(envelope),
          policy: { ...DEFAULT_POLICY },
          createdAt: this.now(),
          expiresAt: this.now() + DEFAULT_POLICY.caseTtlMs,
          switchCount: 0,
          failureCount: 0,
          attempts: [],
          approvals: [],
          events: [],
          execution: {
            id: randomUUID(),
            status: "not_dispatched",
            reference: null,
            dispatchedAt: null,
            confirmedAt: null,
          },
        };
        this.event(state, scope, "proposal.prepared", {
          envelope_digest: state.envelopeDigest,
          policy_id: state.policy.id,
          policy_digest: policyDigest(state),
          created_at: state.createdAt,
          execution_id: state.execution.id,
          case_expires_at: state.expiresAt,
          advisory_only: true,
        });
        await this.persist(tx, scope, state, 0);
        return { caseId: state.id };
      })
    ).state;
  }
  private async change(
    scope: BankingScope,
    operation: string,
    input: CaseCommand & Record<string, unknown>,
    action: (
      state: ApprovalCase,
      tx: WorkflowTransaction
    ) => Promise<CommandResult | void>
  ) {
    const { idempotencyKey, ...details } = input;
    return this.run(scope, operation, idempotencyKey, details, async tx => {
      const state = await tx.get(input.caseId);
      if (!state) return fail("NOT_FOUND", "Approval case not found.");
      if (state.version !== input.expectedVersion)
        return fail(
          "CONFLICT",
          "The approval state changed. Refresh the case before continuing."
        );
      const count = state.events.length;
      if (!verifyCaseProjection(state))
        return fail(
          "PRECONDITION_FAILED",
          "Transaction details failed integrity verification. The case is held."
        );
      if (
        this.now() >= state.expiresAt &&
        !["confirmed", "outcome_unknown", "cancelled", "expired"].includes(
          state.status
        )
      ) {
        state.status = "expired";
        for (const a of state.attempts)
          if (a.status === "pending") a.status = "expired";
        this.event(state, scope, "case.expired");
        state.version++;
        await this.persist(tx, scope, state, count);
        return fail(
          "PRECONDITION_FAILED",
          "The approval case expired. Prepare a new review."
        );
      }
      const result = await action(state, tx);
      if (state.events.length !== count) {
        state.version++;
        await this.persist(tx, scope, state, count);
      }
      return result ?? { caseId: state.id };
    });
  }
  async begin(
    scope: BankingScope,
    input: CaseCommand & { method: CredentialId; reviewedDigest: string }
  ) {
    return (
      await this.change(scope, "begin", input, async (state, tx) => {
        if (state.status !== "review")
          return fail("CONFLICT", "This case is no longer awaiting review.");
        if (input.reviewedDigest !== state.envelopeDigest)
          return fail(
            "CONFLICT",
            "Review the current transaction details before authorising."
          );
        if (tx.failedProofs >= state.policy.maxFailures)
          return fail(
            "TOO_MANY_REQUESTS",
            "Authorisation is locked. Use bank recovery."
          );
        const eligibility = credentialEligibility(
          SANDBOX_CREDENTIALS.find(c => c.id === input.method),
          state.policy
        );
        this.event(state, scope, "method.evaluated", {
          method: input.method,
          allowed: eligibility.allowed,
          reason: eligibility.reason,
        });
        if (!eligibility.allowed)
          return fail(
            "PRECONDITION_FAILED",
            "This method cannot sign this transaction. Use an eligible signing credential."
          );
        const attempt = this.challenge(state, scope, input.method);
        state.status = "awaiting_approval";
        this.event(state, scope, "review.confirmed", {
          envelope_digest: input.reviewedDigest,
        });
        this.event(state, scope, "attempt.created", {
          attempt_id: attempt.id,
          method: attempt.method,
          generation: attempt.generation,
          attempt_digest: attemptDigest(attempt),
        });
      })
    ).state;
  }
  async switchMethod(
    scope: BankingScope,
    input: CaseCommand & {
      method: CredentialId;
      oldAttemptId: string;
      reason: string;
    }
  ) {
    return (
      await this.change(scope, "switch", input, async (state, tx) => {
        this.event(state, scope, "fallback.requested", {
          old_attempt_id: input.oldAttemptId,
          requested_method: input.method,
          reason: input.reason,
        });
        if (
          this.eligibleEvidence(state).some(e => e.personId === scope.personId)
        ) {
          this.event(state, scope, "fallback.evaluated", {
            allowed: false,
            reason: "APPROVAL_ALREADY_RECORDED",
          });
          return;
        }
        if (state.status !== "awaiting_approval")
          return fail(
            "CONFLICT",
            "The case cannot switch methods in its current state."
          );
        const old =
          this.active(state) ?? state.attempts[state.attempts.length - 1];
        if (
          !old ||
          old.id !== input.oldAttemptId ||
          !["pending", "expired"].includes(old.status)
        )
          return fail(
            "CONFLICT",
            "The active attempt changed. Refresh its status."
          );
        const eligible = credentialEligibility(
          SANDBOX_CREDENTIALS.find(c => c.id === input.method),
          state.policy
        );
        const allowed =
          eligible.allowed &&
          state.switchCount < state.policy.maxSwitches &&
          tx.failedProofs < state.policy.maxFailures;
        this.event(state, scope, "fallback.evaluated", {
          allowed,
          reason: allowed
            ? eligible.reason
            : eligible.allowed
              ? "BUDGET_EXHAUSTED"
              : eligible.reason,
        });
        if (!allowed)
          return fail(
            "PRECONDITION_FAILED",
            "This fallback is not permitted. The signing policy and retry limits remain unchanged."
          );
        old.status = "superseded";
        state.switchCount++;
        const next = this.challenge(state, scope, input.method);
        this.event(state, scope, "attempt.superseded", {
          old_attempt_id: old.id,
          new_attempt_id: next.id,
        });
        this.event(state, scope, "attempt.created", {
          attempt_id: next.id,
          method: next.method,
          generation: next.generation,
          attempt_digest: attemptDigest(next),
        });
      })
    ).state;
  }
  async approve(
    scope: BankingScope,
    input: CaseCommand & { attemptId: string; proof: string }
  ) {
    return (
      await this.change(scope, "approve", input, async (state, tx) => {
        const attempt = state.attempts.find(a => a.id === input.attemptId);
        if (
          !attempt ||
          attempt.status !== "pending" ||
          attempt.personId !== scope.personId ||
          state.status !== "awaiting_approval"
        ) {
          this.event(state, scope, "proof.rejected", {
            attempt_id: input.attemptId,
            reason: "STALE_OR_INELIGIBLE",
          });
          return fail(
            "CONFLICT",
            "That challenge is no longer active. Refresh the current approval."
          );
        }
        if (this.now() >= attempt.expiresAt) {
          attempt.status = "expired";
          this.event(state, scope, "attempt.expired", {
            attempt_id: attempt.id,
          });
          return fail(
            "PRECONDITION_FAILED",
            "The challenge expired. Request a fresh authorisation attempt."
          );
        }
        if (
          state.failureCount >= state.policy.maxFailures ||
          tx.failedProofs >= state.policy.maxFailures
        )
          return fail(
            "TOO_MANY_REQUESTS",
            "Authorisation is locked. Use the bank recovery process."
          );
        const proof = await this.verifier.verify(
          scope,
          state,
          attempt,
          input.proof
        );
        const eligible = credentialEligibility(
          SANDBOX_CREDENTIALS.find(c => c.id === attempt.method),
          state.policy
        );
        if (
          !proof.valid ||
          !eligible.allowed ||
          proof.personId !== scope.personId ||
          proof.envelopeDigest !== state.envelopeDigest ||
          attempt.envelopeDigest !== state.envelopeDigest ||
          this.now() >= attempt.expiresAt ||
          this.now() >= state.expiresAt
        ) {
          state.failureCount++;
          tx.failedProofs++;
          this.event(state, scope, "proof.rejected", {
            attempt_id: attempt.id,
            reason: "PROOF_OR_POLICY_REJECTED",
          });
          return fail(
            "BAD_REQUEST",
            "The approval proof did not satisfy the current transaction policy."
          );
        }
        attempt.status = "accepted";
        state.approvals.push({
          attemptId: attempt.id,
          personId: scope.personId,
          method: attempt.method,
          acceptedAt: this.now(),
          expiresAt: Math.min(
            this.now() + state.policy.evidenceTtlMs,
            state.expiresAt
          ),
          envelopeDigest: state.envelopeDigest,
          proofRef: proof.proofRef,
        });
        this.event(state, scope, "approval.accepted", {
          attempt_id: attempt.id,
          method: attempt.method,
          envelope_digest: state.envelopeDigest,
          proof_ref: proof.proofRef,
          approval_digest: approvalDigest(
            state.approvals[state.approvals.length - 1]
          ),
        });
        const people = new Set(
          this.eligibleEvidence(state).map(e => e.personId)
        );
        if (people.size >= state.policy.requiredPeople)
          state.status = "approved";
      })
    ).state;
  }
  async cancel(scope: BankingScope, input: CaseCommand) {
    return (
      await this.change(scope, "cancel", input, async state => {
        if (["outcome_unknown", "confirmed"].includes(state.status))
          return fail(
            "CONFLICT",
            "Dispatch may have occurred. Reconcile the existing bank reference; do not reverse automatically."
          );
        if (state.status === "cancelled") return;
        state.status = "cancelled";
        for (const a of state.attempts)
          if (a.status === "pending") a.status = "cancelled";
        this.event(state, scope, "case.cancelled", {
          payment_dispatched: false,
        });
      })
    ).state;
  }
  async dispatch(
    scope: BankingScope,
    input: CaseCommand & { simulateLostResponse: boolean }
  ) {
    const result = await this.change(scope, "dispatch", input, async state => {
      const eligible = this.eligibleEvidence(state);
      if (
        state.status !== "approved" ||
        state.execution.status !== "not_dispatched"
      )
        return fail(
          "CONFLICT",
          "This payment is not eligible for a new dispatch. Check its current status."
        );
      if (
        state.policy.id !== DEFAULT_POLICY.id ||
        state.policy.version !== DEFAULT_POLICY.version ||
        BigInt(state.envelope.amountMinor) >
          BigInt(DEFAULT_POLICY.maxAmountMinor)
      )
        return fail(
          "PRECONDITION_FAILED",
          "The current bank policy requires a new review."
        );
      if (
        new Set(eligible.map(e => e.personId)).size <
        state.policy.requiredPeople
      ) {
        state.status = "expired";
        this.event(state, scope, "approval.expired", {
          new_review_required: true,
        });
        return fail(
          "PRECONDITION_FAILED",
          "The required fresh human approvals are not available. Prepare a new review."
        );
      }
      state.status = "outcome_unknown";
      state.execution.status = "outcome_unknown";
      state.execution.dispatchedAt = this.now();
      this.event(state, scope, "execution.intent_committed", {
        execution_id: state.execution.id,
        envelope_digest: state.envelopeDigest,
        mode: state.mode,
      });
    });
    if (!result.replay) {
      try {
        const receipt = await this.executor.submit(
          scope,
          result.state,
          input.simulateLostResponse
        );
        return this.settle(scope, result.state.id, receipt);
      } catch {
        /* No retry: retain the original execution identity for reconciliation. */
      }
    }
    return (await this.store.read(scope, input.caseId))!;
  }
  async reconcile(scope: BankingScope, input: CaseCommand) {
    const result = await this.change(scope, "reconcile", input, async state => {
      if (state.status !== "outcome_unknown")
        return fail(
          "CONFLICT",
          "Only an unresolved bank outcome requires reconciliation."
        );
      this.event(state, scope, "execution.status_requested", {
        execution_id: state.execution.id,
      });
    });
    if (result.replay) return result.state;
    const receipt = await this.executor.lookup(scope, result.state);
    return receipt
      ? this.settle(scope, result.state.id, receipt)
      : result.state;
  }
  async recoverSandbox(scope: BankingScope, input: CaseCommand) {
    const result = await this.change(
      scope,
      "recover_sandbox",
      input,
      async state => {
        if (
          state.mode !== "sandbox" ||
          state.status !== "outcome_unknown" ||
          !this.executor.recoverSandbox
        )
          return fail(
            "PRECONDITION_FAILED",
            "Only a stalled sandbox simulator can be recovered here. Live bank outcomes require bank reconciliation."
          );
        this.event(state, scope, "execution.simulator_recovery_requested", {
          execution_id: state.execution.id,
          simulated: true,
        });
      }
    );
    if (result.replay) return result.state;
    const receipt = await this.executor.recoverSandbox!(scope, result.state);
    return this.settle(scope, result.state.id, receipt);
  }
  private async settle(
    scope: BankingScope,
    caseId: string,
    receipt: { reference: string; confirmedAt: number }
  ) {
    await this.store.transaction(scope, async tx => {
      const state = await tx.get(caseId);
      if (!state || state.status === "confirmed") return;
      if (state.status !== "outcome_unknown")
        throw new Error("Unexpected bank settlement state");
      const count = state.events.length;
      state.status = "confirmed";
      state.execution.status = "confirmed";
      state.execution.reference = receipt.reference;
      state.execution.confirmedAt = receipt.confirmedAt;
      this.event(state, scope, "execution.confirmed", {
        execution_id: state.execution.id,
        bank_reference: receipt.reference,
        confirmed_at: receipt.confirmedAt,
        mode: state.mode,
      });
      state.version++;
      await this.persist(tx, scope, state, count);
    });
    return (await this.store.read(scope, caseId))!;
  }
}
