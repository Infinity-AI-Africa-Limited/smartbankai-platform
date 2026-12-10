import { verifyCaseProjection } from "./integrity";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { protectedProcedure, router } from "../_core/trpc";
import {
  caseCommandSchema,
  methodSchema,
  prepareTransferSchema,
} from "../../shared/banking";
import {
  bankingScope,
  credentialEligibility,
  DEFAULT_POLICY,
  experienceMode,
  requireOperations,
  requireSandbox,
  SANDBOX_ACCOUNTS,
  SANDBOX_BENEFICIARIES,
  SANDBOX_CREDENTIALS,
} from "./policy";
import { MySqlWorkflowStore } from "./store";
import { BankingWorkflow } from "./workflow";
import { sandboxExecutor, sandboxProofVerifier } from "./adapters";
import { routeIntent, SANDBOX_ACTIVITY, SANDBOX_BILLS } from "./intents";
import { envelopeDigest, makeAudit, verifyAuditChain } from "./audit";

const store = new MySqlWorkflowStore();
const workflow = new BankingWorkflow(
  store,
  sandboxProofVerifier,
  sandboxExecutor
);
const customer = protectedProcedure.use(({ ctx, next }) =>
  next({ ctx: { ...ctx, banking: bankingScope(ctx.user) } })
);
const sandbox = customer.use(({ ctx, next }) => {
  requireSandbox();
  return next({ ctx });
});
const operations = protectedProcedure.use(({ ctx, next }) =>
  next({ ctx: { ...ctx, banking: requireOperations(ctx.user) } })
);
const caseId = z.object({ caseId: z.string().uuid() }).strict();
export const bankingRouter = router({
  bootstrap: customer.query(({ ctx }) => {
    const mode = experienceMode();
    return {
      mode,
      customerName: ctx.user.name?.split(" ")[0] || "there",
      serverNow: Date.now(),
      accounts: mode === "sandbox" ? SANDBOX_ACCOUNTS : [],
      beneficiaries: mode === "sandbox" ? SANDBOX_BENEFICIARIES : [],
      credentials:
        mode === "sandbox"
          ? SANDBOX_CREDENTIALS.map(c => ({
              ...c,
              eligibility: credentialEligibility(c, DEFAULT_POLICY),
            }))
          : [],
      activity: mode === "sandbox" ? [...SANDBOX_ACTIVITY] : [],
      bills: mode === "sandbox" ? SANDBOX_BILLS : [],
      policy: DEFAULT_POLICY,
      integration: {
        accounts: false,
        proofVerifier: false,
        coreBanking: false,
        hsmCheckpoint: false,
        externalWitness: false,
        mlAdvice: false,
      },
      notice:
        mode === "sandbox"
          ? "Sandbox experience · sample balances and simulated approvals. No real money moves."
          : "Your bank connection is not configured. Account information and transactions are unavailable.",
    };
  }),
  intent: sandbox
    .input(z.object({ message: z.string().trim().min(1).max(500) }).strict())
    .mutation(({ input }) => routeIntent(input.message)),
  prepare: sandbox
    .input(prepareTransferSchema)
    .mutation(({ ctx, input }) => workflow.prepare(ctx.banking, input)),
  cases: customer.query(({ ctx }) => store.list(ctx.banking)),
  case: customer.input(caseId).query(async ({ ctx, input }) => {
    const state = await store.read(ctx.banking, input.caseId);
    if (!state)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Approval case not found.",
      });
    return state;
  }),
  begin: sandbox
    .input(
      caseCommandSchema.extend({
        method: methodSchema,
        reviewedDigest: z.string().length(43),
      })
    )
    .mutation(({ ctx, input }) => workflow.begin(ctx.banking, input)),
  switchMethod: sandbox
    .input(
      caseCommandSchema.extend({
        method: methodSchema,
        oldAttemptId: z.string().uuid(),
        reason: z.enum([
          "hardware_unavailable",
          "challenge_expired",
          "prefer_mobile",
          "retry",
        ]),
      })
    )
    .mutation(({ ctx, input }) => workflow.switchMethod(ctx.banking, input)),
  simulateApproval: sandbox
    .input(
      caseCommandSchema.extend({
        attemptId: z.string().uuid(),
        proof: z.string().min(1).max(100),
      })
    )
    .mutation(({ ctx, input }) => workflow.approve(ctx.banking, input)),
  cancel: sandbox
    .input(caseCommandSchema)
    .mutation(({ ctx, input }) => workflow.cancel(ctx.banking, input)),
  dispatch: sandbox
    .input(
      caseCommandSchema.extend({
        simulateLostResponse: z.boolean().default(false),
      })
    )
    .mutation(({ ctx, input }) => workflow.dispatch(ctx.banking, input)),
  reconcile: sandbox
    .input(caseCommandSchema)
    .mutation(({ ctx, input }) => workflow.reconcile(ctx.banking, input)),
  recoverSandbox: sandbox
    .input(caseCommandSchema)
    .mutation(({ ctx, input }) => workflow.recoverSandbox(ctx.banking, input)),
  operationsCases: operations.query(({ ctx }) => store.list(ctx.banking, true)),
  operationsEvidence: operations.input(caseId).query(async ({ ctx, input }) => {
    const snapshot = await store.snapshot(ctx.banking, input.caseId, true);
    if (!snapshot)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Approval case not found.",
      });
    const { state, entries } = snapshot;
    const verification = verifyAuditChain(entries);
    verification.valid =
      verifyCaseProjection(state) &&
      verification.valid &&
      entries.length === state.events.length &&
      envelopeDigest(state.envelope) === state.envelopeDigest &&
      entries.every(
        (entry, i) =>
          makeAudit(
            ctx.banking,
            state.id,
            state.events[i],
            i + 1,
            entries[i - 1]?.eventHash ?? null
          ).canonicalEvent === entry.canonicalEvent
      );
    return {
      state,
      entries,
      verification,
      assurance:
        "Local hash-chain integrity only. No external witness, HSM signature or deletion-proof storage is connected.",
      witnessStatus: "not_witnessed" as const,
    };
  }),
});
