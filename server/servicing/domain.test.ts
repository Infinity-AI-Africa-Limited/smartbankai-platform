import { describe, expect, it } from "vitest";
import {
  active,
  assertReplay,
  assertVersion,
  canReadRequest,
  digest,
  exactInvoiceMinor,
  nextInvoiceStatus,
  nextRequestStatus,
  owner,
  requestScope,
  requireManager,
  staffTenant,
  type Actor,
} from "./domain";
import {
  auditListSchema,
  beneficiaryDraftSchema,
  invoiceCreateSchema,
  requestCreateSchema,
  requestListSchema,
  requestUpdateSchema,
  settingsSaveSchema,
  type ServiceRequest,
} from "../../shared/servicing";

const customer: Actor = {
  id: 12,
  role: "user",
  tenantId: 7,
  isActive: true,
  name: "Synthetic customer",
};
const analyst: Actor = { ...customer, id: 13, role: "analyst" };
const manager: Actor = { ...customer, id: 14, role: "tenant_admin" };
const platformOwner: Actor = {
  ...customer,
  id: 15,
  role: "platform_owner",
  tenantId: null,
};
const row: ServiceRequest = {
  id: "00000000-0000-4000-8000-000000000001",
  reference: "SR-SYNTHETIC",
  tenantId: 7,
  customerUserId: 12,
  kind: "support",
  subject: "Sample support",
  description: "Internal sample description",
  status: "open",
  assignedToUserId: null,
  version: 1,
  createdAt: 1,
  updatedAt: 1,
};
const key = "00000000-0000-4000-8000-000000000002";
const create = {
  kind: "support",
  subject: "Sample support",
  description: "Masked sample description",
  idempotencyKey: key,
};

describe("servicing authorization and tenant isolation", () => {
  it("requires active membership for every capability", () => {
    expect(() => active({ ...customer, isActive: false })).toThrow();
    expect(() => owner({ ...platformOwner, isActive: false })).toThrow();
    expect(() => staffTenant({ ...analyst, isActive: false })).toThrow();
    expect(() =>
      canReadRequest({ ...customer, isActive: false }, row)
    ).toThrow();
  });
  it("keeps customers out of staff reads, owner operations and settings writes", () => {
    expect(() => staffTenant(customer)).toThrow();
    expect(() => owner(customer)).toThrow();
    expect(() => requireManager(analyst)).toThrow();
    expect(() => requireManager(customer)).toThrow();
    expect(() => requireManager(manager)).not.toThrow();
  });
  it("derives staff tenant and rejects foreign tenant or missing membership", () => {
    expect(staffTenant(analyst)).toBe(7);
    expect(staffTenant(manager, 7)).toBe(7);
    expect(() => staffTenant(analyst, 8)).toThrow();
    expect(() => staffTenant({ ...analyst, tenantId: null })).toThrow();
  });
  it("allows owner global reads but requires an explicit existing tenant for settings", () => {
    expect(staffTenant(platformOwner)).toBeUndefined();
    expect(staffTenant(platformOwner, 9, true)).toBe(9);
    expect(() => staffTenant(platformOwner, undefined, true)).toThrow();
    expect(() => staffTenant(platformOwner, 0)).toThrow();
  });
  it("limits customers to own support in their tenant", () => {
    expect(() => canReadRequest(customer, row)).not.toThrow();
    for (const other of [
      { ...row, tenantId: 8 },
      { ...row, customerUserId: 22 },
      { ...row, kind: "fraud_review" as const },
    ])
      expect(() => canReadRequest(customer, other)).toThrow();
    expect(() => requestScope(customer, 8)).toThrow();
    expect(() => canReadRequest(analyst, { ...row, tenantId: 8 })).toThrow();
    expect(() =>
      canReadRequest(platformOwner, { ...row, tenantId: 8 })
    ).not.toThrow();
  });
});

describe("internal servicing transitions and optimistic versions", () => {
  it("permits only customer replies, not status changes or assignment", () => {
    expect(nextRequestStatus(customer, row, "reply")).toBe("open");
    for (const action of [
      "assign_to_me",
      "investigate",
      "escalate",
      "review",
      "close",
    ] as const)
      expect(() => nextRequestStatus(customer, row, action)).toThrow();
  });
  it("supports an internal investigation/escalation/review/close path", () => {
    expect(nextRequestStatus(analyst, row, "investigate")).toBe(
      "investigating"
    );
    expect(
      nextRequestStatus(
        analyst,
        { ...row, status: "investigating" },
        "escalate"
      )
    ).toBe("escalated");
    expect(
      nextRequestStatus(manager, { ...row, status: "escalated" }, "review")
    ).toBe("reviewed");
    expect(
      nextRequestStatus(manager, { ...row, status: "reviewed" }, "close")
    ).toBe("closed");
  });
  it("denies analyst review/close, foreign reassignment, skipped and terminal transitions", () => {
    expect(() => nextRequestStatus(analyst, row, "review")).toThrow();
    expect(() =>
      nextRequestStatus(analyst, { ...row, status: "reviewed" }, "close")
    ).toThrow();
    expect(() => nextRequestStatus(manager, row, "close")).toThrow();
    expect(() =>
      nextRequestStatus(
        analyst,
        { ...row, assignedToUserId: 99 },
        "assign_to_me"
      )
    ).toThrow();
    expect(() =>
      nextRequestStatus(customer, { ...row, status: "closed" }, "reply")
    ).toThrow();
    expect(() =>
      nextRequestStatus(manager, { ...row, status: "reviewed" }, "investigate")
    ).toThrow();
  });
  it("rejects stale version and changed-payload replay but accepts identical replay", () => {
    expect(() => assertVersion(2, 1)).toThrow();
    expect(() => assertVersion(2, 2)).not.toThrow();
    expect(digest({ a: 1, b: 2 })).toBe(digest({ b: 2, a: 1 }));
    expect(() =>
      assertReplay(digest(create), digest({ ...create, subject: "Changed" }))
    ).toThrow();
    expect(() => assertReplay(digest(create), digest(create))).not.toThrow();
  });
});

describe("prototype invoice arithmetic and lifecycle", () => {
  it.each([
    ["0.01", "1"],
    ["1", "100"],
    ["12.3", "1230"],
    ["9999999999.99", "999999999999"],
  ])("converts %s to exact minor %s", (input, expected) =>
    expect(exactInvoiceMinor(input)).toBe(expected)
  );
  it.each([
    "0",
    "0.00",
    "-1",
    "1e5",
    "1.001",
    "01",
    "10000000000",
    "Infinity",
    "NaN",
    " 1 ",
  ])("rejects invalid amount %s", input =>
    expect(() => exactInvoiceMinor(input)).toThrow()
  );
  it("never treats settlement as a real payment and prevents terminal mutation", () => {
    expect(nextInvoiceStatus("draft", "issue")).toBe("issued");
    expect(nextInvoiceStatus("issued", "settle_sample")).toBe("settled_sample");
    expect(nextInvoiceStatus("issued", "cancel")).toBe("cancelled");
    expect(nextInvoiceStatus("draft", "cancel")).toBe("cancelled");
    expect(() => nextInvoiceStatus("draft", "settle_sample")).toThrow();
    for (const status of ["cancelled", "settled_sample"] as const)
      for (const action of ["issue", "cancel", "settle_sample"] as const)
        expect(() => nextInvoiceStatus(status, action)).toThrow();
  });
});

describe("strict schema privacy and input bounds", () => {
  it("accepts masked reference text but rejects likely raw PII and credentials", () => {
    expect(requestCreateSchema.safeParse(create).success).toBe(true);
    for (const description of [
      "Account 01234567890",
      "BVN 123-456-789-01",
      "Password: unsafe",
      "Bearer tokenvalue",
      "Contact synthetic@example.test",
      "PIN=1234",
      "Text\u0000hidden",
    ])
      expect(
        requestCreateSchema.safeParse({ ...create, description }).success
      ).toBe(false);
    expect(
      requestCreateSchema.safeParse({
        ...create,
        description: "Sample account •••• 1234 needs support",
      }).success
    ).toBe(true);
  });
  it("rejects arbitrary payload, large fields and non-allowlisted sample references", () => {
    expect(
      requestCreateSchema.safeParse({
        ...create,
        payload: { password: "secret" },
      }).success
    ).toBe(false);
    expect(
      requestCreateSchema.safeParse({
        ...create,
        description: "x".repeat(2001),
      }).success
    ).toBe(false);
    expect(
      requestCreateSchema.safeParse({ ...create, sampleEntryId: "sample-7" })
        .success
    ).toBe(false);
    expect(
      requestCreateSchema.safeParse({ ...create, sampleEntryId: "sample-6" })
        .success
    ).toBe(true);
    expect(
      requestCreateSchema.safeParse({ ...create, linkedCaseId: "not-a-case" })
        .success
    ).toBe(false);
  });
  it("bounds pagination and literal audit search", () => {
    expect(requestListSchema.parse({})).toMatchObject({ limit: 25, offset: 0 });
    expect(requestListSchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(requestListSchema.safeParse({ offset: 10001 }).success).toBe(false);
    expect(auditListSchema.safeParse({ query: "x".repeat(81) }).success).toBe(
      false
    );
  });
  it("permits suffix-only unverified beneficiary drafts", () => {
    const draft = {
      name: "Sample Person",
      bank: "Sample Bank",
      accountSuffix: "1234",
    };
    expect(beneficiaryDraftSchema.safeParse(draft).success).toBe(true);
    expect(
      beneficiaryDraftSchema.safeParse({
        ...draft,
        accountSuffix: "1234567890",
      }).success
    ).toBe(false);
    expect(
      beneficiaryDraftSchema.safeParse({ ...draft, verified: true }).success
    ).toBe(false);
  });
  it("enforces inert threshold ordering and bounded reason/version", () => {
    const settings = {
      expectedVersion: 0,
      reviewThreshold: 50,
      escalationThreshold: 80,
      inAppEnabled: true,
      reason: "Internal prototype test",
      idempotencyKey: key,
    };
    expect(settingsSaveSchema.safeParse(settings).success).toBe(true);
    expect(
      settingsSaveSchema.safeParse({ ...settings, reviewThreshold: 81 }).success
    ).toBe(false);
    expect(
      settingsSaveSchema.safeParse({ ...settings, escalationThreshold: 101 })
        .success
    ).toBe(false);
    expect(
      settingsSaveSchema.safeParse({ ...settings, enableAgent: true }).success
    ).toBe(false);
    expect(
      requestUpdateSchema.safeParse({
        id: row.id,
        expectedVersion: 0,
        idempotencyKey: key,
        action: "reply",
        message: "Sample reply",
      }).success
    ).toBe(false);
  });
  it("enforces YYYY-MM and exact currency input only", () => {
    const invoice = {
      tenantId: 7,
      period: "2026-12",
      amount: "99.99",
      idempotencyKey: key,
    };
    expect(invoiceCreateSchema.safeParse(invoice).success).toBe(true);
    for (const period of ["2026-13", "2026-00", "2026-1", "2026-12-01"])
      expect(
        invoiceCreateSchema.safeParse({ ...invoice, period }).success
      ).toBe(false);
    expect(
      invoiceCreateSchema.safeParse({ ...invoice, currency: "USD" }).success
    ).toBe(false);
  });
});
