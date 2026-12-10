import type {
  ApprovalAttempt,
  ApprovalCase,
  AcceptedApproval,
  CaseStatus,
} from "../../shared/banking";
import { domainHash, envelopeDigest } from "./audit";

export const policyDigest = (state: ApprovalCase) =>
  domainHash("SmartBankAI/ApprovalPolicy/v1", state.policy);
export function attemptDigest(attempt: ApprovalAttempt) {
  const { status: _status, ...binding } = attempt;
  return domainHash("SmartBankAI/SigningAttempt/v1", binding);
}
export const approvalDigest = (approval: AcceptedApproval) =>
  domainHash("SmartBankAI/AcceptedApproval/v1", approval);
export function approvalHasEvidence(
  state: ApprovalCase,
  approval: AcceptedApproval
): boolean {
  const attempt = state.attempts.find(a => a.id === approval.attemptId);
  return (
    !!attempt &&
    attempt.status === "accepted" &&
    attempt.personId === approval.personId &&
    attempt.method === approval.method &&
    attempt.envelopeDigest === approval.envelopeDigest &&
    state.events.some(
      e =>
        e.type === "attempt.created" &&
        e.details.attempt_id === attempt.id &&
        e.details.attempt_digest === attemptDigest(attempt)
    ) &&
    state.events.some(
      e =>
        e.type === "approval.accepted" &&
        e.actor === approval.personId &&
        e.details.attempt_id === approval.attemptId &&
        e.details.approval_digest === approvalDigest(approval)
    )
  );
}
/** Detects state-projection corruption against the event stream. External witnessing is still required against a privileged rewrite of both. */
export function verifyCaseProjection(state: ApprovalCase): boolean {
  try {
    const proposal = state.events[0];
    if (
      !proposal ||
      proposal.type !== "proposal.prepared" ||
      envelopeDigest(state.envelope) !== state.envelopeDigest ||
      proposal.details.envelope_digest !== state.envelopeDigest ||
      proposal.details.policy_digest !== policyDigest(state) ||
      proposal.details.execution_id !== state.execution.id ||
      proposal.details.case_expires_at !== state.expiresAt ||
      proposal.details.created_at !== state.createdAt ||
      proposal.actor !== state.personId ||
      state.envelope.customerRef !== state.personId ||
      state.envelope.tenantId !== String(state.tenantId)
    )
      return false;
    if (
      state.switchCount !==
        state.events.filter(e => e.type === "attempt.superseded").length ||
      state.failureCount !==
        state.events.filter(
          e =>
            e.type === "proof.rejected" &&
            e.details.reason === "PROOF_OR_POLICY_REJECTED"
        ).length
    )
      return false;
    if (
      state.approvals.some(a => !approvalHasEvidence(state, a)) ||
      new Set(state.approvals.map(a => a.personId)).size !==
        state.approvals.length
    )
      return false;
    if (
      state.attempts.some(
        a =>
          !state.events.some(
            e =>
              e.type === "attempt.created" &&
              e.details.attempt_id === a.id &&
              e.details.attempt_digest === attemptDigest(a)
          )
      )
    )
      return false;
    let expected: CaseStatus = "review";
    const acceptedPeople = new Set<string>();
    for (const event of state.events) {
      if (event.type === "attempt.created") expected = "awaiting_approval";
      if (event.type === "approval.accepted") {
        const evidence = state.approvals.find(
          a => a.attemptId === event.details.attempt_id
        );
        if (!evidence || !approvalHasEvidence(state, evidence)) return false;
        acceptedPeople.add(evidence.personId);
        if (acceptedPeople.size >= state.policy.requiredPeople)
          expected = "approved";
      }
      if (event.type === "execution.intent_committed") {
        if (
          event.details.execution_id !== state.execution.id ||
          event.details.envelope_digest !== state.envelopeDigest ||
          event.at !== state.execution.dispatchedAt
        )
          return false;
        expected = "outcome_unknown";
      }
      if (event.type === "execution.confirmed") {
        if (
          event.details.execution_id !== state.execution.id ||
          event.details.bank_reference !== state.execution.reference ||
          event.details.confirmed_at !== state.execution.confirmedAt
        )
          return false;
        expected = "confirmed";
      }
      if (event.type === "case.cancelled") expected = "cancelled";
      if (["case.expired", "approval.expired"].includes(event.type))
        expected = "expired";
    }
    const executionStatus =
      expected === "confirmed"
        ? "confirmed"
        : state.events.some(e => e.type === "execution.intent_committed")
          ? "outcome_unknown"
          : "not_dispatched";
    return (
      state.status === expected && state.execution.status === executionStatus
    );
  } catch {
    return false;
  }
}
