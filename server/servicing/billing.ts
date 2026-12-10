import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { servicingInvoices } from "../../drizzle/schema";
import type {
  InvoiceCreateInput,
  InvoiceTransitionInput,
  PrototypeInvoice,
} from "../../shared/servicing";
import type { Actor } from "./domain";
import {
  assertVersion,
  exactInvoiceMinor,
  fail,
  nextInvoiceStatus,
  owner,
} from "./domain";
import {
  appendEvent,
  command,
  database,
  existingTenant,
  notify,
} from "./repository";

export async function listInvoices(actor: Actor, tenantId?: number) {
  owner(actor);
  const db = await database();
  if (tenantId !== undefined) await existingTenant(db, tenantId);
  // Fetch an explicit bounded coverage rather than silently mixing a fake legacy ledger.
  const items: PrototypeInvoice[] = await db
    .select()
    .from(servicingInvoices)
    .where(
      tenantId === undefined
        ? undefined
        : eq(servicingInvoices.tenantId, tenantId)
    )
    .orderBy(desc(servicingInvoices.createdAt), desc(servicingInvoices.id))
    .limit(1000);
  const totals = { draft: BigInt(0), issued: BigInt(0), settled: BigInt(0) };
  for (const invoice of items) {
    if (invoice.status === "draft") totals.draft += BigInt(invoice.amountMinor);
    if (invoice.status === "issued")
      totals.issued += BigInt(invoice.amountMinor);
    if (invoice.status === "settled_sample")
      totals.settled += BigInt(invoice.amountMinor);
  }
  return {
    items,
    totalsMinor: {
      draft: String(totals.draft),
      issued: String(totals.issued),
      settled: String(totals.settled),
    },
    currency: "NGN" as const,
    coverage: `Latest ${items.length} prototype SQL invoices${tenantId === undefined ? " across all tenants" : ` for tenant ${tenantId}`}; maximum 1000. Totals cover only these rows; cancelled invoices excluded. Sample settlement is not payment or collection.`,
  };
}
export async function createInvoice(
  actor: Actor,
  input: InvoiceCreateInput
): Promise<PrototypeInvoice> {
  owner(actor);
  const amountMinor = exactInvoiceMinor(input.amount);
  const result = await command(
    actor,
    input.tenantId,
    "billing.create",
    input,
    "invoice",
    async tx => {
      const [existing] = await tx
        .select({ id: servicingInvoices.id })
        .from(servicingInvoices)
        .where(
          and(
            eq(servicingInvoices.tenantId, input.tenantId),
            eq(servicingInvoices.period, input.period)
          )
        )
        .limit(1)
        .for("update");
      if (existing)
        fail(
          "CONFLICT",
          "A prototype invoice already exists for this tenant and period."
        );
      const now = Date.now();
      const invoice: PrototypeInvoice = {
        id: randomUUID(),
        tenantId: input.tenantId,
        period: input.period,
        amountMinor,
        currency: "NGN",
        status: "draft",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await tx.insert(servicingInvoices).values(invoice);
      await appendEvent(
        tx,
        actor,
        input.tenantId,
        invoice.id,
        "invoice_created",
        "Draft internal prototype invoice created. No collection or real revenue is represented.",
        now
      );
      await notify(
        tx,
        input.tenantId,
        actor.id,
        null,
        "Prototype invoice created",
        now
      );
      return { kind: "invoice" as const, value: invoice };
    }
  );
  return result.value;
}
export async function transitionInvoice(
  actor: Actor,
  input: InvoiceTransitionInput
): Promise<PrototypeInvoice> {
  owner(actor);
  const db = await database();
  const [before] = await db
    .select({ tenantId: servicingInvoices.tenantId })
    .from(servicingInvoices)
    .where(eq(servicingInvoices.id, input.id))
    .limit(1);
  if (!before) fail("NOT_FOUND", "Prototype invoice not found.");
  const result = await command(
    actor,
    before.tenantId,
    "billing.transition",
    input,
    "invoice",
    async tx => {
      const [current] = await tx
        .select()
        .from(servicingInvoices)
        .where(
          and(
            eq(servicingInvoices.id, input.id),
            eq(servicingInvoices.tenantId, before.tenantId)
          )
        )
        .limit(1)
        .for("update");
      if (!current) fail("NOT_FOUND", "Prototype invoice not found.");
      assertVersion(current.version, input.expectedVersion);
      const status = nextInvoiceStatus(current.status, input.action);
      const invoice: PrototypeInvoice = {
        ...current,
        status,
        version: current.version + 1,
        updatedAt: Date.now(),
      };
      await tx
        .update(servicingInvoices)
        .set({ status, version: invoice.version, updatedAt: invoice.updatedAt })
        .where(
          and(
            eq(servicingInvoices.id, input.id),
            eq(servicingInvoices.version, input.expectedVersion)
          )
        );
      await appendEvent(
        tx,
        actor,
        before.tenantId,
        input.id,
        `invoice_${input.action}`,
        input.reason,
        invoice.updatedAt
      );
      await notify(
        tx,
        before.tenantId,
        actor.id,
        null,
        "Prototype invoice updated",
        invoice.updatedAt
      );
      return { kind: "invoice" as const, value: invoice };
    }
  );
  return result.value;
}
