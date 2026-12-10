import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { z } from "zod";
import type { Directory } from "../../shared/servicing";
import { beneficiaryDraftSchema } from "../../shared/servicing";
import {
  servicingBeneficiaryDrafts,
  servicingDirectories,
} from "../../drizzle/schema";
import {
  requireSandbox,
  SANDBOX_ACCOUNTS,
  SANDBOX_BENEFICIARIES,
} from "../banking/policy";
import type { Actor } from "./domain";
import { customerTenant, digest, fail } from "./domain";
import {
  appendEvent,
  authorizeTenant,
  database,
  locked,
  type Reader,
} from "./repository";

async function directoryAt(
  db: Reader,
  actor: Actor,
  tenantId: number
): Promise<Directory> {
  const [row] = await db
    .select()
    .from(servicingDirectories)
    .where(
      and(
        eq(servicingDirectories.tenantId, tenantId),
        eq(servicingDirectories.userId, actor.id)
      )
    )
    .limit(1);
  const drafts = await db
    .select({
      id: servicingBeneficiaryDrafts.id,
      name: servicingBeneficiaryDrafts.name,
      bank: servicingBeneficiaryDrafts.bank,
      maskedAccount: servicingBeneficiaryDrafts.maskedAccount,
    })
    .from(servicingBeneficiaryDrafts)
    .where(
      and(
        eq(servicingBeneficiaryDrafts.tenantId, tenantId),
        eq(servicingBeneficiaryDrafts.userId, actor.id)
      )
    )
    .orderBy(
      asc(servicingBeneficiaryDrafts.createdAt),
      asc(servicingBeneficiaryDrafts.id)
    )
    .limit(100);
  return {
    initialized: !!row,
    profile: row
      ? {
          reference: row.reference,
          displayName: row.displayName,
          identityStatus: "synthetic_not_verified",
        }
      : null,
    accounts: row?.accounts ?? [],
    beneficiaries: row?.beneficiaries ?? [],
    drafts: drafts.map(d => ({ ...d, verification: "unverified_draft" })),
    source: "sql_prototype",
    asOf: Date.now(),
  };
}
export async function getDirectory(actor: Actor): Promise<Directory> {
  const tenantId = customerTenant(actor);
  const db = await database();
  await authorizeTenant(db, actor, tenantId);
  return directoryAt(db, actor, tenantId);
}
export async function initializeDirectory(actor: Actor): Promise<Directory> {
  const tenantId = customerTenant(actor);
  requireSandbox();
  return locked(actor, tenantId, async tx => {
    const id = `${tenantId}:${actor.id}`;
    const [existing] = await tx
      .select({ id: servicingDirectories.id })
      .from(servicingDirectories)
      .where(eq(servicingDirectories.id, id))
      .limit(1)
      .for("update");
    if (!existing) {
      await tx.insert(servicingDirectories).values({
        id,
        tenantId,
        userId: actor.id,
        reference: `SYNTH-${tenantId}-${actor.id}`,
        displayName: "Synthetic customer profile",
        accounts: SANDBOX_ACCOUNTS.map(a => ({ ...a })),
        beneficiaries: SANDBOX_BENEFICIARIES.map(b => ({ ...b })),
        createdAt: Date.now(),
      });
      await appendEvent(
        tx,
        actor,
        tenantId,
        `directory:${actor.id}`,
        "directory_initialized",
        "Explicitly initialized owned synthetic directory. Identity is not verified; execution catalogue unchanged."
      );
    }
    return directoryAt(tx, actor, tenantId);
  });
}
export async function saveBeneficiaryDraft(
  actor: Actor,
  input: z.infer<typeof beneficiaryDraftSchema>
): Promise<Directory> {
  const tenantId = customerTenant(actor);
  requireSandbox();
  return locked(actor, tenantId, async tx => {
    const current = await directoryAt(tx, actor, tenantId);
    if (!current.initialized)
      fail(
        "PRECONDITION_FAILED",
        "Initialize the sample directory explicitly first."
      );
    const dedupeDigest = digest(input);
    const [existing] = await tx
      .select({ id: servicingBeneficiaryDrafts.id })
      .from(servicingBeneficiaryDrafts)
      .where(
        and(
          eq(servicingBeneficiaryDrafts.tenantId, tenantId),
          eq(servicingBeneficiaryDrafts.userId, actor.id),
          eq(servicingBeneficiaryDrafts.dedupeDigest, dedupeDigest)
        )
      )
      .limit(1)
      .for("update");
    if (!existing) {
      if (current.drafts.length >= 100)
        fail(
          "BAD_REQUEST",
          "This prototype permits at most 100 beneficiary drafts."
        );
      await tx.insert(servicingBeneficiaryDrafts).values({
        id: randomUUID(),
        tenantId,
        userId: actor.id,
        name: input.name,
        bank: input.bank,
        maskedAccount: `•••• ${input.accountSuffix}`,
        dedupeDigest,
        createdAt: Date.now(),
      });
      await appendEvent(
        tx,
        actor,
        tenantId,
        `directory:${actor.id}`,
        "beneficiary_draft_saved",
        "Unverified suffix-only draft saved; no name enquiry or executable payee was created."
      );
    }
    return directoryAt(tx, actor, tenantId);
  });
}
