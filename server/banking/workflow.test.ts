import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type {
  ApprovalCase,
  BankingScope,
  PrepareTransferInput,
} from "../../shared/banking";
import {
  BankingWorkflow,
  type BankExecutor,
  type HumanProofVerifier,
} from "./workflow";
import { sandboxProofVerifier } from "./adapters";
import { verifyAuditChain, type StoredAudit } from "./audit";
import type {
  CommandResult,
  WorkflowStore,
  WorkflowTransaction,
} from "./store";

// Test double only. The application router always constructs MySqlWorkflowStore.
class TestStore implements WorkflowStore {
  states = new Map<string, ApprovalCase>();
  audits = new Map<string, StoredAudit[]>();
  commands = new Map<string, { fingerprint: string; result: CommandResult }>();
  budgets = new Map<
    string,
    { failedProofs: number; actionCount: number; windowStartedAt: number }
  >();
  failOutbox = false;
  private queue = Promise.resolve();
  async transaction<T>(
    scope: BankingScope,
    callback: (tx: WorkflowTransaction) => Promise<T>
  ): Promise<T> {
    const prior = this.queue;
    let unlock!: () => void;
    this.queue = new Promise(resolve => {
      unlock = resolve;
    });
    await prior;
    const backup = structuredClone({
      states: this.states,
      audits: this.audits,
      commands: this.commands,
      budgets: this.budgets,
    });
    const key = `${scope.tenantId}:${scope.userId}`;
    const tx: WorkflowTransaction = {
      ...(this.budgets.get(key) ?? {
        failedProofs: 0,
        actionCount: 0,
        windowStartedAt: 0,
      }),
      get: id => this.read(scope, id),
      save: async state => {
        this.states.set(state.id, structuredClone(state));
      },
      evidence: async id => structuredClone(this.audits.get(id) ?? []),
      append: async entries => {
        if (this.failOutbox) throw new Error("Outbox unavailable");
        for (const e of entries)
          this.audits.set(e.caseId, [
            ...(this.audits.get(e.caseId) ?? []),
            structuredClone(e),
          ]);
      },
      command: async id => structuredClone(this.commands.get(`${key}:${id}`)),
      remember: async (id, fingerprint, result) => {
        this.commands.set(`${key}:${id}`, { fingerprint, result });
      },
    };
    try {
      const value = await callback(tx);
      this.budgets.set(key, {
        failedProofs: tx.failedProofs,
        actionCount: tx.actionCount,
        windowStartedAt: tx.windowStartedAt,
      });
      return value;
    } catch (error) {
      Object.assign(this, backup);
      throw error;
    } finally {
      unlock();
    }
  }
  async snapshot(scope: BankingScope, id: string, operations = false) {
    const state = await this.read(scope, id, operations);
    return state
      ? { state, entries: await this.evidence(scope, id, operations) }
      : undefined;
  }
  async read(scope: BankingScope, id: string, operations = false) {
    const s = this.states.get(id);
    return s?.tenantId === scope.tenantId &&
      (operations || s.userId === scope.userId)
      ? structuredClone(s)
      : undefined;
  }
  async list(scope: BankingScope, operations = false) {
    return structuredClone(
      [...this.states.values()].filter(
        s =>
          s.tenantId === scope.tenantId &&
          (operations || s.userId === scope.userId)
      )
    );
  }
  async evidence(scope: BankingScope, id: string, operations = false) {
    if (!(await this.read(scope, id, operations))) throw new Error("Not found");
    return structuredClone(this.audits.get(id) ?? []);
  }
}
const scope: BankingScope = { tenantId: 4, userId: 10, personId: "person:10" };
const otherUser = { ...scope, userId: 11, personId: "person:11" };
const otherBank = { ...scope, tenantId: 5 };
const input = (): PrepareTransferInput => ({
  sourceAccountId: "everyday",
  beneficiaryId: "ada-obi",
  amount: "25000",
  narration: "Rent",
  idempotencyKey: randomUUID(),
});
const command = (state: ApprovalCase) => ({
  caseId: state.id,
  expectedVersion: state.version,
  idempotencyKey: randomUUID(),
});
let store: TestStore;
let workflow: BankingWorkflow;
let now: number;
let executor: BankExecutor;
let submitted: number;
let receipt: { reference: string; confirmedAt: number } | null;
async function begun() {
  const review = await workflow.prepare(scope, input());
  return workflow.begin(scope, {
    ...command(review),
    method: "hardware-key",
    reviewedDigest: review.envelopeDigest,
  });
}
async function approved() {
  const state = await begun();
  const a = state.attempts[0];
  return workflow.approve(scope, {
    ...command(state),
    attemptId: a.id,
    proof: `simulate:${a.challenge}`,
  });
}
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SMARTBANK_EXPERIENCE_MODE", "sandbox");
  now = Date.now();
  submitted = 0;
  receipt = null;
  store = new TestStore();
  executor = {
    submit: vi.fn(async (_scope, state, lost) => {
      submitted++;
      receipt = { reference: `SIM-${state.execution.id}`, confirmedAt: now };
      if (lost) throw new Error("Response lost");
      return receipt;
    }),
    lookup: vi.fn(async () => receipt),
  };
  workflow = new BankingWorkflow(
    store,
    sandboxProofVerifier,
    executor,
    () => now
  );
});
describe("banking workflow invariants", () => {
  it("creates an immutable exact-minor-unit review without an approval or dispatch", async () => {
    const s = await workflow.prepare(scope, input());
    expect(s.envelope.amountMinor).toBe("2500000");
    expect(s.envelope.totalMinor).toBe("2505250");
    expect(s.status).toBe("review");
    expect(s.approvals).toEqual([]);
    expect(submitted).toBe(0);
    expect(verifyAuditChain(store.audits.get(s.id)!)).toMatchObject({
      valid: true,
      size: "1",
    });
  });
  it("replays the same prepare command without duplicating a case", async () => {
    const i = input();
    const a = await workflow.prepare(scope, i);
    const b = await workflow.prepare(scope, i);
    expect(a.id).toBe(b.id);
    expect(store.states.size).toBe(1);
  });
  it("rejects idempotency-key reuse with changed content", async () => {
    const i = input();
    await workflow.prepare(scope, i);
    await expect(
      workflow.prepare(scope, { ...i, amount: "26000" })
    ).rejects.toThrow("different details");
  });
  it("keeps identical request keys independent across people", async () => {
    const i = input();
    const a = await workflow.prepare(scope, i);
    const b = await workflow.prepare(otherUser, i);
    expect(a.id).not.toBe(b.id);
  });
  it("rejects unknown bank-owned accounts and beneficiaries", async () => {
    await expect(
      workflow.prepare(scope, { ...input(), beneficiaryId: "invented" })
    ).rejects.toThrow("saved beneficiary");
    expect(store.states.size).toBe(0);
  });
  it("enforces the bank transfer limit", async () => {
    await expect(
      workflow.prepare(scope, { ...input(), amount: "500000.01" })
    ).rejects.toThrow("limit");
  });
  it("rejects approval/dispatch before review", async () => {
    const s = await workflow.prepare(scope, input());
    await expect(
      workflow.dispatch(scope, { ...command(s), simulateLostResponse: false })
    ).rejects.toThrow("not eligible");
    expect(submitted).toBe(0);
  });
  it("requires confirmation of the exact reviewed digest", async () => {
    const s = await workflow.prepare(scope, input());
    await expect(
      workflow.begin(scope, {
        ...command(s),
        method: "hardware-key",
        reviewedDigest: "bad",
      })
    ).rejects.toThrow("current transaction");
  });
  it("does not treat a login OTP as an eligible transaction signer", async () => {
    const s = await workflow.prepare(scope, input());
    await expect(
      workflow.begin(scope, {
        ...command(s),
        method: "authenticator-otp",
        reviewedDigest: s.envelopeDigest,
      })
    ).rejects.toThrow("cannot sign");
    const saved = (await store.read(scope, s.id))!;
    expect(saved.attempts).toHaveLength(0);
    expect(saved.events.at(-1)?.type).toBe("method.evaluated");
  });
  it("detects changed immutable transaction details", async () => {
    const s = await workflow.prepare(scope, input());
    store.states.get(s.id)!.envelope.amountMinor = "1";
    await expect(
      workflow.begin(scope, {
        ...command(s),
        method: "hardware-key",
        reviewedDigest: s.envelopeDigest,
      })
    ).rejects.toThrow("integrity");
  });
  it("prevents customer and cross-bank IDOR", async () => {
    const s = await begun();
    expect(await store.read(otherUser, s.id)).toBeUndefined();
    expect(await store.read(otherBank, s.id, true)).toBeUndefined();
    await expect(workflow.cancel(otherUser, command(s))).rejects.toThrow(
      "not found"
    );
  });
  it("allows tenant operations reads but not customer signing as another person", async () => {
    const s = await begun();
    expect(await store.read(otherUser, s.id, true)).toBeDefined();
    await expect(
      workflow.approve(otherUser, {
        ...command(s),
        attemptId: s.attempts[0].id,
        proof: "simulate:bad",
      })
    ).rejects.toThrow("not found");
  });
  it("supersedes a hardware challenge atomically when switching to software signing", async () => {
    const s = await begun();
    const n = await workflow.switchMethod(scope, {
      ...command(s),
      oldAttemptId: s.attempts[0].id,
      method: "mobile-signer",
      reason: "hardware_unavailable",
    });
    expect(n.attempts[0].status).toBe("superseded");
    expect(n.attempts[1].method).toBe("mobile-signer");
    expect(n.expiresAt).toBe(s.expiresAt);
    expect(n.switchCount).toBe(1);
  });
  it("rejects a late hardware proof after fallback", async () => {
    const s = await begun();
    const old = s.attempts[0];
    const n = await workflow.switchMethod(scope, {
      ...command(s),
      oldAttemptId: old.id,
      method: "mobile-signer",
      reason: "hardware_unavailable",
    });
    await expect(
      workflow.approve(scope, {
        ...command(n),
        attemptId: old.id,
        proof: `simulate:${old.challenge}`,
      })
    ).rejects.toThrow("no longer active");
    expect((await store.read(scope, s.id))!.approvals).toHaveLength(0);
  });
  it("persists a denied downgrade without replacing the active challenge", async () => {
    const s = await begun();
    await expect(
      workflow.switchMethod(scope, {
        ...command(s),
        oldAttemptId: s.attempts[0].id,
        method: "authenticator-otp",
        reason: "hardware_unavailable",
      })
    ).rejects.toThrow("not permitted");
    const n = (await store.read(scope, s.id))!;
    expect(n.attempts).toHaveLength(1);
    expect(n.attempts[0].status).toBe("pending");
    expect(n.events.at(-1)?.details.allowed).toBe(false);
  });
  it("serializes a race between fallback and proof acceptance", async () => {
    const s = await begun();
    const a = s.attempts[0];
    const results = await Promise.allSettled([
      workflow.switchMethod(scope, {
        ...command(s),
        oldAttemptId: a.id,
        method: "mobile-signer",
        reason: "retry",
      }),
      workflow.approve(scope, {
        ...command(s),
        attemptId: a.id,
        proof: `simulate:${a.challenge}`,
      }),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(verifyAuditChain(store.audits.get(s.id)!).valid).toBe(true);
  });
  it("preserves accepted evidence if a later switch is requested", async () => {
    const s = await approved();
    const n = await workflow.switchMethod(scope, {
      ...command(s),
      oldAttemptId: s.attempts[0].id,
      method: "mobile-signer",
      reason: "retry",
    });
    expect(n.approvals).toEqual(s.approvals);
    expect(n.attempts).toHaveLength(1);
    expect(n.status).toBe("approved");
  });
  it("rejects expired proofs and permits bounded renewal without extending the case", async () => {
    const s = await begun();
    now += s.policy.attemptTtlMs + 1;
    await expect(
      workflow.approve(scope, {
        ...command(s),
        attemptId: s.attempts[0].id,
        proof: `simulate:${s.attempts[0].challenge}`,
      })
    ).rejects.toThrow("expired");
    const n = (await store.read(scope, s.id))!;
    const fresh = await workflow.switchMethod(scope, {
      ...command(n),
      oldAttemptId: n.attempts[0].id,
      method: "mobile-signer",
      reason: "challenge_expired",
    });
    expect(fresh.expiresAt).toBe(s.expiresAt);
    expect(fresh.attempts[1].challenge).not.toBe(s.attempts[0].challenge);
  });
  it("expires the case without dispatch when its approval window ends", async () => {
    const s = await begun();
    now = s.expiresAt;
    await expect(
      workflow.approve(scope, {
        ...command(s),
        attemptId: s.attempts[0].id,
        proof: "simulate:any",
      })
    ).rejects.toThrow("case expired");
    expect((await store.read(scope, s.id))?.status).toBe("expired");
    expect(submitted).toBe(0);
  });
  it("enforces an account failure budget across case and method switching", async () => {
    let s = await begun();
    for (let i = 0; i < 5; i++) {
      await expect(
        workflow.approve(scope, {
          ...command(s),
          attemptId: s.attempts[0].id,
          proof: "bad",
        })
      ).rejects.toThrow();
      s = (await store.read(scope, s.id))!;
    }
    await expect(workflow.prepare(scope, input())).rejects.toThrow("locked");
    await expect(
      workflow.switchMethod(scope, {
        ...command(s),
        oldAttemptId: s.attempts[0].id,
        method: "mobile-signer",
        reason: "retry",
      })
    ).rejects.toThrow("not permitted");
    expect(store.budgets.get("4:10")?.failedProofs).toBe(5);
  });
  it("rejects a proof verifier's wrong identity or digest", async () => {
    const verifier: HumanProofVerifier = {
      verify: async () => ({
        valid: true,
        personId: "another-person",
        envelopeDigest: "wrong",
        proofRef: "rejected",
      }),
    };
    workflow = new BankingWorkflow(store, verifier, executor, () => now);
    const s = await begun();
    await expect(
      workflow.approve(scope, {
        ...command(s),
        attemptId: s.attempts[0].id,
        proof: "anything",
      })
    ).rejects.toThrow("did not satisfy");
    expect((await store.read(scope, s.id))!.failureCount).toBe(1);
  });
  it("requires fresh accepted evidence at the independent dispatch gate", async () => {
    const s = await approved();
    now += s.policy.evidenceTtlMs + 1;
    await expect(
      workflow.dispatch(scope, { ...command(s), simulateLostResponse: false })
    ).rejects.toThrow("fresh human approvals");
    expect(submitted).toBe(0);
  });
  it("executes only once across concurrent duplicate dispatches", async () => {
    const s = await approved();
    const i = { ...command(s), simulateLostResponse: false };
    await Promise.all([
      workflow.dispatch(scope, i),
      workflow.dispatch(scope, i),
    ]);
    expect(submitted).toBe(1);
    expect((await store.read(scope, s.id))!.status).toBe("confirmed");
  });
  it("retains the same identity after a lost response, never blindly resends, and reconciles", async () => {
    const s = await approved();
    const i = { ...command(s), simulateLostResponse: true };
    const unknown = await workflow.dispatch(scope, i);
    expect(unknown.status).toBe("outcome_unknown");
    const replay = await workflow.dispatch(scope, i);
    expect(replay.execution.id).toBe(s.execution.id);
    expect(submitted).toBe(1);
    await expect(workflow.cancel(scope, command(unknown))).rejects.toThrow(
      "Reconcile"
    );
    const confirmed = await workflow.reconcile(scope, command(unknown));
    expect(confirmed.status).toBe("confirmed");
    expect(confirmed.execution.id).toBe(s.execution.id);
    expect(submitted).toBe(1);
  });
  it("keeps an unresolved outcome honest when status lookup finds no receipt", async () => {
    const s = await approved();
    const unknown = await workflow.dispatch(scope, {
      ...command(s),
      simulateLostResponse: true,
    });
    receipt = null;
    const n = await workflow.reconcile(scope, command(unknown));
    expect(n.status).toBe("outcome_unknown");
    expect(n.execution.reference).toBeNull();
  });
  it("rolls back state and commands if durable evidence cannot be committed", async () => {
    const s = await approved();
    const before = structuredClone(store.states.get(s.id));
    store.failOutbox = true;
    await expect(
      workflow.dispatch(scope, { ...command(s), simulateLostResponse: false })
    ).rejects.toThrow("Outbox unavailable");
    expect(store.states.get(s.id)).toEqual(before);
    expect(submitted).toBe(0);
  });
  it("fails closed on tampered or missing audit evidence", async () => {
    const s = await approved();
    store.audits.get(s.id)![0].eventHash = "tampered";
    await expect(
      workflow.dispatch(scope, { ...command(s), simulateLostResponse: false })
    ).rejects.toThrow("Audit integrity");
    expect(submitted).toBe(0);
  });
  it("rejects an incomplete prior evidence stream", async () => {
    const s = await begun();
    store.audits.get(s.id)!.pop();
    await expect(workflow.cancel(scope, command(s))).rejects.toThrow(
      "incomplete"
    );
  });
  it("cancels before dispatch and rejects a late approval", async () => {
    const s = await begun();
    const cancelled = await workflow.cancel(scope, command(s));
    await expect(
      workflow.approve(scope, {
        ...command(cancelled),
        attemptId: s.attempts[0].id,
        proof: `simulate:${s.attempts[0].challenge}`,
      })
    ).rejects.toThrow("no longer active");
    expect(submitted).toBe(0);
  });
  it("does not reset failure budgets with a rate window", async () => {
    let s = await begun();
    await expect(
      workflow.approve(scope, {
        ...command(s),
        attemptId: s.attempts[0].id,
        proof: "bad",
      })
    ).rejects.toThrow();
    now += 61_000;
    s = (await store.read(scope, s.id))!;
    await workflow.switchMethod(scope, {
      ...command(s),
      oldAttemptId: s.attempts[0].id,
      method: "mobile-signer",
      reason: "retry",
    });
    expect(store.budgets.get("4:10")?.failedProofs).toBe(1);
  });
});

describe("projection integrity and recovery regressions", () => {
  it("rejects a fabricated approved projection without an approval event", async () => {
    const s = await workflow.prepare(scope, input());
    const corrupt = store.states.get(s.id)!;
    corrupt.status = "approved";
    corrupt.approvals.push({
      attemptId: randomUUID(),
      personId: scope.personId,
      method: "hardware-key",
      acceptedAt: now,
      expiresAt: now + 100000,
      envelopeDigest: s.envelopeDigest,
      proofRef: "invented",
    });
    await expect(
      workflow.dispatch(scope, {
        ...command(corrupt),
        simulateLostResponse: false,
      })
    ).rejects.toThrow("integrity");
    expect(submitted).toBe(0);
  });
  it("rejects an extended approval lifetime not bound to the accepted evidence", async () => {
    const s = await approved();
    const corrupt = store.states.get(s.id)!;
    corrupt.approvals[0].expiresAt += 100000;
    await expect(
      workflow.dispatch(scope, {
        ...command(corrupt),
        simulateLostResponse: false,
      })
    ).rejects.toThrow("integrity");
    expect(submitted).toBe(0);
  });
  it("rejects changed policy and execution identity projections", async () => {
    const s = await approved();
    const corrupt = store.states.get(s.id)!;
    corrupt.policy.requiredPeople = 0;
    await expect(
      workflow.dispatch(scope, {
        ...command(corrupt),
        simulateLostResponse: false,
      })
    ).rejects.toThrow("integrity");
    corrupt.policy.requiredPeople = 1;
    corrupt.execution.id = randomUUID();
    await expect(
      workflow.dispatch(scope, {
        ...command(corrupt),
        simulateLostResponse: false,
      })
    ).rejects.toThrow("integrity");
    expect(submitted).toBe(0);
  });
  it("turns expired accepted evidence into a clear new-review outcome", async () => {
    const s = await approved();
    now += s.policy.evidenceTtlMs + 1;
    await expect(
      workflow.dispatch(scope, { ...command(s), simulateLostResponse: false })
    ).rejects.toThrow("new review");
    const expired = (await store.read(scope, s.id))!;
    expect(expired.status).toBe("expired");
    expect(expired.events.at(-1)?.type).toBe("approval.expired");
    expect((await workflow.prepare(scope, input())).status).toBe("review");
  });
  it("does not issue unbudgeted lookups when a reconciliation command is replayed", async () => {
    const s = await approved();
    const unknown = await workflow.dispatch(scope, {
      ...command(s),
      simulateLostResponse: true,
    });
    receipt = null;
    const i = command(unknown);
    await workflow.reconcile(scope, i);
    await workflow.reconcile(scope, i);
    expect(executor.lookup).toHaveBeenCalledTimes(1);
  });
  it("keeps a pre-submit failure unresolved until explicit same-ID simulator recovery", async () => {
    executor.submit = vi.fn(async () => {
      submitted++;
      throw new Error("Process interrupted before simulator receipt");
    });
    executor.recoverSandbox = vi.fn(async (_scope, state) => ({
      reference: `SIM-${state.execution.id}`,
      confirmedAt: now,
    }));
    const s = await approved();
    const unknown = await workflow.dispatch(scope, {
      ...command(s),
      simulateLostResponse: false,
    });
    expect(unknown.status).toBe("outcome_unknown");
    const checked = await workflow.reconcile(scope, command(unknown));
    expect(checked.status).toBe("outcome_unknown");
    const recovered = await workflow.recoverSandbox(scope, command(checked));
    expect(recovered.status).toBe("confirmed");
    expect(recovered.execution.id).toBe(s.execution.id);
    expect(executor.recoverSandbox).toHaveBeenCalledTimes(1);
    expect(submitted).toBe(1);
  });
  it("cannot use simulator recovery for a normal review or an adapter without that capability", async () => {
    const s = await workflow.prepare(scope, input());
    await expect(workflow.recoverSandbox(scope, command(s))).rejects.toThrow(
      "stalled sandbox"
    );
  });
});
