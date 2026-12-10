import { createHash } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  bankingCases,
  bankingCommands,
  bankingEvidenceOutbox,
  bankingScopeLocks,
} from "../../drizzle/schema";
import type { ApprovalCase, BankingScope } from "../../shared/banking";
import { getDb } from "../db";
import type { StoredAudit } from "./audit";

export type CommandResult = {
  caseId?: string;
  error?: { code: string; message: string };
};
export interface WorkflowTransaction {
  failedProofs: number;
  actionCount: number;
  windowStartedAt: number;
  get(id: string): Promise<ApprovalCase | undefined>;
  save(state: ApprovalCase): Promise<void>;
  evidence(id: string): Promise<StoredAudit[]>;
  append(entries: StoredAudit[], at: number): Promise<void>;
  command(
    key: string
  ): Promise<{ fingerprint: string; result: CommandResult } | undefined>;
  remember(
    key: string,
    fingerprint: string,
    result: CommandResult,
    at: number
  ): Promise<void>;
}
export interface WorkflowStore {
  snapshot(
    scope: BankingScope,
    id: string,
    operations?: boolean
  ): Promise<{ state: ApprovalCase; entries: StoredAudit[] } | undefined>;
  transaction<T>(
    scope: BankingScope,
    callback: (tx: WorkflowTransaction) => Promise<T>
  ): Promise<T>;
  read(
    scope: BankingScope,
    id: string,
    operations?: boolean
  ): Promise<ApprovalCase | undefined>;
  list(scope: BankingScope, operations?: boolean): Promise<ApprovalCase[]>;
  evidence(
    scope: BankingScope,
    id: string,
    operations?: boolean
  ): Promise<StoredAudit[]>;
}
const scopeKey = (scope: BankingScope) => `${scope.tenantId}:${scope.userId}`;
const commandId = (scope: BankingScope, key: string) =>
  createHash("sha256")
    .update(`${scopeKey(scope)}:${key}`)
    .digest("hex");
const unavailable = () =>
  new TRPCError({
    code: "SERVICE_UNAVAILABLE",
    message:
      "The durable banking workflow store is unavailable. Nothing new has been sent.",
  });

export class MySqlWorkflowStore implements WorkflowStore {
  async snapshot(scope: BankingScope, id: string, operations = false) {
    const db = await getDb();
    if (!db) throw unavailable();
    return db.transaction(async tx => {
      const [row] = await tx
        .select()
        .from(bankingCases)
        .where(
          and(
            eq(bankingCases.id, id),
            eq(bankingCases.tenantId, scope.tenantId),
            operations ? undefined : eq(bankingCases.userId, scope.userId)
          )
        )
        .limit(1)
        .for("update");
      if (!row) return undefined;
      const entries = (
        await tx
          .select()
          .from(bankingEvidenceOutbox)
          .where(
            and(
              eq(bankingEvidenceOutbox.caseId, id),
              eq(bankingEvidenceOutbox.tenantId, scope.tenantId)
            )
          )
          .orderBy(asc(bankingEvidenceOutbox.sequence))
          .for("update")
      ).map(r => ({
        canonicalEvent: r.canonicalEvent,
        eventHash: r.eventHash,
        sequence: r.sequence,
        caseId: r.caseId,
      }));
      return { state: row.state, entries };
    });
  }

  async transaction<T>(
    scope: BankingScope,
    callback: (tx: WorkflowTransaction) => Promise<T>
  ): Promise<T> {
    const db = await getDb();
    if (!db) throw unavailable();
    return db.transaction(async sql => {
      const key = scopeKey(scope);
      await sql
        .insert(bankingScopeLocks)
        .values({ scopeKey: key })
        .onDuplicateKeyUpdate({ set: { scopeKey: key } });
      const [lock] = await sql
        .select()
        .from(bankingScopeLocks)
        .where(eq(bankingScopeLocks.scopeKey, key))
        .for("update");
      if (!lock) throw unavailable();
      const tx: WorkflowTransaction = {
        failedProofs: lock.failedProofs,
        actionCount: lock.actionCount,
        windowStartedAt: lock.windowStartedAt,
        get: async id => {
          const [row] = await sql
            .select()
            .from(bankingCases)
            .where(
              and(
                eq(bankingCases.id, id),
                eq(bankingCases.tenantId, scope.tenantId),
                eq(bankingCases.userId, scope.userId)
              )
            )
            .for("update");
          return row?.state;
        },
        save: async state => {
          if (
            state.tenantId !== scope.tenantId ||
            state.userId !== scope.userId
          )
            throw new Error("Workflow scope mismatch");
          await sql
            .insert(bankingCases)
            .values({
              id: state.id,
              tenantId: state.tenantId,
              userId: state.userId,
              state,
              version: state.version,
              updatedAt:
                state.events[state.events.length - 1]?.at ?? state.createdAt,
            })
            .onDuplicateKeyUpdate({
              set: {
                state,
                version: state.version,
                updatedAt:
                  state.events[state.events.length - 1]?.at ?? state.createdAt,
              },
            });
        },
        evidence: async id =>
          (
            await sql
              .select()
              .from(bankingEvidenceOutbox)
              .where(
                and(
                  eq(bankingEvidenceOutbox.caseId, id),
                  eq(bankingEvidenceOutbox.tenantId, scope.tenantId)
                )
              )
              .orderBy(asc(bankingEvidenceOutbox.sequence))
              .for("update")
          ).map(r => ({
            canonicalEvent: r.canonicalEvent,
            eventHash: r.eventHash,
            sequence: r.sequence,
            caseId: r.caseId,
          })),
        append: async (entries, at) => {
          if (!entries.length) return;
          await sql.insert(bankingEvidenceOutbox).values(
            entries.map(e => ({
              id: JSON.parse(e.canonicalEvent).event_id as string,
              caseId: e.caseId,
              tenantId: scope.tenantId,
              sequence: e.sequence,
              canonicalEvent: e.canonicalEvent,
              eventHash: e.eventHash,
              createdAt: at,
            }))
          );
        },
        command: async id => {
          const [row] = await sql
            .select()
            .from(bankingCommands)
            .where(eq(bankingCommands.id, commandId(scope, id)))
            .limit(1)
            .for("update");
          return row
            ? { fingerprint: row.fingerprint, result: row.result }
            : undefined;
        },
        remember: async (id, fingerprint, result, at) => {
          await sql.insert(bankingCommands).values({
            id: commandId(scope, id),
            scopeKey: key,
            fingerprint,
            caseId: result.caseId ?? null,
            result,
            createdAt: at,
          });
        },
      };
      const result = await callback(tx);
      await sql
        .update(bankingScopeLocks)
        .set({
          failedProofs: tx.failedProofs,
          actionCount: tx.actionCount,
          windowStartedAt: tx.windowStartedAt,
        })
        .where(eq(bankingScopeLocks.scopeKey, key));
      return result;
    });
  }
  async read(scope: BankingScope, id: string, operations = false) {
    const db = await getDb();
    if (!db) throw unavailable();
    const [row] = await db
      .select()
      .from(bankingCases)
      .where(
        and(
          eq(bankingCases.id, id),
          eq(bankingCases.tenantId, scope.tenantId),
          operations ? undefined : eq(bankingCases.userId, scope.userId)
        )
      )
      .limit(1);
    return row?.state;
  }
  async list(scope: BankingScope, operations = false) {
    const db = await getDb();
    if (!db) throw unavailable();
    return (
      await db
        .select()
        .from(bankingCases)
        .where(
          and(
            eq(bankingCases.tenantId, scope.tenantId),
            operations ? undefined : eq(bankingCases.userId, scope.userId)
          )
        )
        .orderBy(desc(bankingCases.updatedAt))
        .limit(50)
    ).map(r => r.state);
  }
  async evidence(scope: BankingScope, id: string, operations = false) {
    if (!(await this.read(scope, id, operations)))
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Approval case not found.",
      });
    const db = await getDb();
    if (!db) throw unavailable();
    return (
      await db
        .select()
        .from(bankingEvidenceOutbox)
        .where(
          and(
            eq(bankingEvidenceOutbox.caseId, id),
            eq(bankingEvidenceOutbox.tenantId, scope.tenantId)
          )
        )
        .orderBy(asc(bankingEvidenceOutbox.sequence))
    ).map(r => ({
      canonicalEvent: r.canonicalEvent,
      eventHash: r.eventHash,
      sequence: r.sequence,
      caseId: r.caseId,
    }));
  }
}
