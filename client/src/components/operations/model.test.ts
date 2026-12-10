import { describe, expect, it } from "vitest";
import {
  allowedRequestActions,
  csvCell,
  displayDate,
  evidenceExport,
  maskIdentifier,
  reportCsv,
  reportSnapshot,
  resolveTenantScope,
} from "./model";
import {
  requestCreateSchema,
  requestUpdateSchema,
  settingsSaveSchema,
  type ReportArtifact,
} from "@shared/servicing";

const admin = { role: "tenant_admin", tenantId: 7, isActive: true };
const owner = { role: "platform_owner", tenantId: null, isActive: true };
const uuid = "00000000-0000-4000-8000-000000000001";
const artifact: ReportArtifact = {
  title: "Internal snapshot",
  source: "sql_prototype",
  asOf: 1700000000000,
  scopeTenantId: 7,
  coverage: "Latest 1 of 3; maximum 100",
  rows: [
    {
      reference: '=HYPERLINK("bad")',
      kind: "support",
      status: "open",
      createdAt: 1700000000000,
    },
  ],
  disclaimer: "Internal synthetic prototype, not a statement",
  digest: "abc123",
};

describe("authenticated tenant selection", () => {
  it("distinguishes loading and signed-out states", () => {
    expect(resolveTenantScope(null, null, true).status).toBe("loading");
    expect(resolveTenantScope(null, null).status).toBe("unauthenticated");
  });
  it("derives staff scope without a default demonstration tenant", () => {
    expect(resolveTenantScope(admin, null)).toMatchObject({
      status: "ready",
      tenantId: 7,
      canManage: true,
      isOwner: false,
    });
    expect(
      resolveTenantScope({ ...admin, role: "analyst" }, null)
    ).toMatchObject({ status: "ready", tenantId: 7, canManage: false });
  });
  it("requires an explicit owner tenant even if owner has membership metadata", () => {
    expect(resolveTenantScope(owner, null)).toMatchObject({
      status: "selection_required",
      isOwner: true,
    });
    expect(
      resolveTenantScope({ ...owner, tenantId: 7 }, null).tenantId
    ).toBeUndefined();
    expect(resolveTenantScope(owner, "19")).toMatchObject({
      status: "ready",
      tenantId: 19,
    });
    expect(resolveTenantScope({ ...owner, role: "admin" }, "19").status).toBe(
      "ready"
    );
  });
  it.each([
    "0",
    "-1",
    "4.5",
    "04",
    "1e2",
    "Infinity",
    "2147483648",
    "4 OR 1=1",
    "",
    " 7",
  ])("rejects malformed owner selection %s", value => {
    expect(resolveTenantScope(owner, value).status).toBe("selection_required");
    expect(resolveTenantScope(owner, value).tenantId).toBeUndefined();
  });
  it("denies cross-tenant and malformed staff URLs instead of ignoring overrides", () => {
    expect(resolveTenantScope(admin, "8").status).toBe("forbidden");
    expect(resolveTenantScope(admin, "x").status).toBe("forbidden");
    expect(resolveTenantScope(admin, "7").status).toBe("ready");
  });
  it.each([
    { ...admin, isActive: false },
    { ...owner, isActive: false },
    { ...admin, role: "user" },
    { ...admin, tenantId: null },
    { ...admin, role: "unknown" },
  ])("denies inactive, customer, unassigned and unknown-role actors", actor => {
    expect(resolveTenantScope(actor, null).status).toBe("forbidden");
    expect(resolveTenantScope(actor, null).canManage).toBe(false);
  });
});

describe("internal workflow controls", () => {
  it("never presents banking command or regulated decision actions", () => {
    expect(allowedRequestActions("open", true)).toEqual([
      "reply",
      "assign_to_me",
      "investigate",
      "escalate",
      "review",
    ]);
    expect(allowedRequestActions("escalated", false)).toContain("investigate");
    expect(allowedRequestActions("escalated", false)).not.toContain("escalate");
  });
  it("withholds manager actions from analysts", () => {
    expect(allowedRequestActions("open", false)).not.toContain("review");
    expect(allowedRequestActions("reviewed", false)).not.toContain("close");
    expect(allowedRequestActions("reviewed", true)).toContain("close");
  });
  it("has no closed-record updates or early close controls", () => {
    expect(allowedRequestActions("closed", true)).toEqual([]);
    expect(allowedRequestActions("investigating", true)).not.toContain("close");
    expect(allowedRequestActions("investigating", true)).not.toContain(
      "investigate"
    );
  });
  it("validates reasons and expected versions against shared contract", () => {
    expect(
      requestUpdateSchema.safeParse({
        id: uuid,
        expectedVersion: 1,
        action: "reply",
        message: "Reasoned internal reply",
        idempotencyKey: uuid,
      }).success
    ).toBe(true);
    expect(
      requestUpdateSchema.safeParse({
        id: uuid,
        expectedVersion: 0,
        action: "review",
        message: "x",
        idempotencyKey: uuid,
      }).success
    ).toBe(false);
    expect(
      requestUpdateSchema.safeParse({
        id: uuid,
        expectedVersion: 1,
        action: "approve",
        message: "Not an approval",
        idempotencyKey: uuid,
      }).success
    ).toBe(false);
  });
});

describe("local exports", () => {
  it.each([
    "=1+1",
    "+SUM(A1:A2)",
    "-1+2",
    "@SUM(A1:A2)",
    "  =1",
    "\t=1",
    "\r=1",
    "\n=1",
    "\uFEFF=1",
    "\u0000=1",
  ])("neutralises spreadsheet prefix %s", value => {
    expect(csvCell(value).startsWith("\"'")).toBe(true);
  });
  it("quotes delimiters and doubles internal quotes without altering Unicode", () => {
    expect(csvCell('Àdá, "review"')).toBe('"Àdá, ""review"""');
    expect(csvCell(null)).toBe('""');
  });
  it("downloads the report's actual rows, scope, coverage and digest", () => {
    const snapshot = reportSnapshot(artifact, 7);
    expect(snapshot.rows).toEqual(artifact.rows);
    expect(reportCsv(artifact, 7)).toContain('"\'=HYPERLINK(""bad"")"');
    expect(reportCsv(artifact, 7)).toContain('"Latest 1 of 3; maximum 100"');
    expect(reportCsv(artifact, 7)).toContain('"abc123"');
  });
  it("rejects cross-tenant report exports", () => {
    expect(() => reportSnapshot(artifact, 8)).toThrow(/scope/);
    expect(() => reportCsv(artifact, 8)).toThrow(/scope/);
  });
  it("allowlists report fields and bounds rows", () => {
    const tainted = {
      ...artifact,
      privateSecret: "never exported",
      rows: [{ ...artifact.rows[0], rawPII: "never exported" }],
    };
    expect(JSON.stringify(reportSnapshot(tainted, 7))).not.toContain(
      "never exported"
    );
    expect(() =>
      reportSnapshot(
        { ...artifact, rows: Array(101).fill(artifact.rows[0]) },
        7
      )
    ).toThrow();
  });
  it("exports only a matching already loaded unwitnessed evidence snapshot", () => {
    const snapshot = {
      state: { id: uuid },
      entries: [{ canonicalEvent: "existing" }],
      witnessStatus: "not_witnessed",
      verification: { valid: true },
    };
    const exported = evidenceExport(snapshot, uuid);
    expect(exported.snapshot).toBe(snapshot);
    expect(exported.witnessStatus).toBe("not_witnessed");
    expect(exported).not.toHaveProperty("acknowledged");
    expect(() => evidenceExport(snapshot, "different")).toThrow();
    expect(() =>
      evidenceExport({ ...snapshot, witnessStatus: "witnessed" }, uuid)
    ).toThrow();
  });
});

describe("privacy and honest defaults", () => {
  it("masks identifiers and handles absent/invalid timestamps without invented values", () => {
    expect(maskIdentifier("0123456789")).toBe("••••6789");
    expect(maskIdentifier("1234")).toBe("••••");
    expect(maskIdentifier("••••6789")).toBe("••••6789");
    expect(maskIdentifier(null)).toBe("Not available");
    expect(displayDate("invalid")).toBe("Not available");
    expect(displayDate(null)).toBe("Not available");
  });
  it.each([
    "Account number 0123456789",
    "OTP: 123456",
    "Email me at name@example.com",
  ])(
    "shared internal form rejects likely raw PII/credentials: %s",
    description => {
      expect(
        requestCreateSchema.safeParse({
          tenantId: 7,
          kind: "support",
          subject: "Masked support",
          description,
          idempotencyKey: uuid,
        }).success
      ).toBe(false);
    }
  );
  it("permits masked internal selected-row context without inventing case linkage", () => {
    const parsed = requestCreateSchema.parse({
      tenantId: 7,
      kind: "fraud_review",
      subject: "Internal transaction-17",
      description: "Review legacy record transaction-17; no banking decision.",
      idempotencyKey: uuid,
    });
    expect(parsed).not.toHaveProperty("linkedCaseId");
    expect(parsed).not.toHaveProperty("sampleEntryId");
  });
  it("requires bounded ordered settings, a reason and an expected version", () => {
    const settings = {
      tenantId: 7,
      expectedVersion: 0,
      reviewThreshold: 50,
      escalationThreshold: 80,
      inAppEnabled: true,
      reason: "Internal prototype calibration",
      idempotencyKey: uuid,
    };
    expect(settingsSaveSchema.safeParse(settings).success).toBe(true);
    expect(
      settingsSaveSchema.safeParse({ ...settings, reviewThreshold: 90 }).success
    ).toBe(false);
    expect(
      settingsSaveSchema.safeParse({ ...settings, escalationThreshold: 101 })
        .success
    ).toBe(false);
    expect(
      settingsSaveSchema.safeParse({ ...settings, reason: "" }).success
    ).toBe(false);
    expect(
      settingsSaveSchema.safeParse({ ...settings, reviewThreshold: NaN })
        .success
    ).toBe(false);
  });
});
