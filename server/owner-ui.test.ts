import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  auditCsv,
  auditEventHref,
  canUseOwnerWorkspace,
  csv,
  csvCell,
  eventCsv,
  formatMinor,
  invoiceActions,
  invoiceCsv,
  isoDate,
  matchesAudit,
  newCommandKey,
  parseTenantSelection,
  scopedHref,
  validMajorAmount,
  validReason,
  type InvoiceRow,
} from "../client/src/components/owner/model";
import {
  invoiceCreateSchema,
  invoiceTransitionSchema,
  settingsSaveSchema,
} from "../shared/servicing";

const invoice: InvoiceRow = {
  id: "1688f193-1996-494b-adde-34183acf644e",
  tenantId: 53,
  period: "2026-12",
  amountMinor: "999999999999",
  currency: "NGN",
  status: "draft",
  version: 3,
  createdAt: 1796904000000,
  updatedAt: 1796905000000,
};

describe("owner UI access and tenant scope", () => {
  it.each(["platform_owner", "admin"])(
    "allows only active owner alias %s",
    role => {
      expect(canUseOwnerWorkspace({ role, isActive: true })).toBe(true);
      expect(canUseOwnerWorkspace({ role, isActive: false })).toBe(false);
    }
  );
  it.each(["tenant_admin", "analyst", "user", "unknown", "", "PLATFORM_OWNER"])(
    "denies non-owner role %s",
    role => {
      expect(canUseOwnerWorkspace({ role, isActive: true })).toBe(false);
    }
  );
  it("denies absent identities", () => {
    expect(canUseOwnerWorkspace(null)).toBe(false);
    expect(canUseOwnerWorkspace(undefined)).toBe(false);
  });
  it.each([
    null,
    undefined,
    "",
    "0",
    "-1",
    "4.5",
    "01",
    " 4",
    "1e2",
    "2147483648",
    "9007199254740993",
    "abc",
  ])("does not silently default invalid tenant %s", value => {
    expect(parseTenantSelection(value)).toBeUndefined();
  });
  it("accepts positive bounded SQL tenant IDs", () => {
    expect(parseTenantSelection("53")).toBe(53);
    expect(parseTenantSelection("2147483647")).toBe(2147483647);
  });
  it("propagates explicit tenant to agent, servicing and evidence links", () => {
    expect(scopedHref("/agents/fraud", 53)).toBe("/agents/fraud?tenantId=53");
    expect(scopedHref("/tenant/workspace?tab=review", 53)).toBe(
      "/tenant/workspace?tab=review&tenantId=53"
    );
    expect(scopedHref("/tenant/approval-cases#evidence", 53)).toBe(
      "/tenant/approval-cases?tenantId=53#evidence"
    );
    expect(scopedHref("/agents/fraud")).toBe("/agents/fraud");
  });
});

describe("exact NGN invoice presentation", () => {
  it.each([
    ["0", "NGN 0.00"],
    ["1", "NGN 0.01"],
    ["101", "NGN 1.01"],
    ["999999999999", "NGN 9,999,999,999.99"],
    ["900719925474099312345", "NGN 9,007,199,254,740,993,123.45"],
  ])(
    "formats exact minor string %s without floating point",
    (value, result) => {
      expect(formatMinor(value)).toBe(result);
    }
  );
  it.each(["", "-1", "1.00", "1e4", "NaN", "Infinity", " 101"])(
    "rejects malformed minor string %s",
    value => expect(() => formatMinor(value)).toThrow()
  );
  it.each(["0.01", "1", "1.1", "1250.50", "9999999999.99"])(
    "accepts exact positive major amount %s",
    amount => expect(validMajorAmount(amount)).toBe(true)
  );
  it.each([
    "0",
    "0.00",
    "-1",
    "+1",
    "01",
    "1.001",
    "1e2",
    "1,000",
    "1.",
    "",
    " 1",
    "10000000000",
  ])("rejects unsafe or non-positive major amount %s", amount =>
    expect(validMajorAmount(amount)).toBe(false)
  );
  it("only offers valid unsettled transitions and never a payment action", () => {
    expect(invoiceActions("draft")).toEqual(["issue", "cancel"]);
    expect(invoiceActions("issued")).toEqual(["settle_sample", "cancel"]);
    expect(invoiceActions("settled_sample")).toEqual([]);
    expect(invoiceActions("cancelled")).toEqual([]);
  });
  it("exports exact minor strings and omits unrelated injected fields", () => {
    const data = invoiceCsv([
      {
        ...invoice,
        secret: "DO_NOT_EXPORT",
        customerAccount: "RAW_ACCOUNT",
      } as InvoiceRow,
    ]);
    expect(data).toContain('"999999999999"');
    expect(data).toContain('"sql_prototype_not_revenue"');
    expect(data).toContain('"draft","3"');
    expect(data).not.toContain("DO_NOT_EXPORT");
    expect(data).not.toContain("RAW_ACCOUNT");
    expect(data).not.toContain("paid");
  });
});

describe("allowlisted metadata CSV and audit date filters", () => {
  it("routes references to real domain screens and leaves private directory metadata unlinked", () => {
    expect(
      auditEventHref({
        tenantId: 53,
        action: "invoice_issue",
        requestId: invoice.id,
      })
    ).toBe("/billing?tenantId=53");
    expect(
      auditEventHref({
        tenantId: 53,
        action: "settings_saved",
        requestId: "settings:53",
      })
    ).toBe("/settings?tenantId=53");
    expect(
      auditEventHref({
        tenantId: 53,
        action: "notification_read",
        requestId: "notification:1",
      })
    ).toBe("/notifications");
    expect(
      auditEventHref({
        tenantId: 53,
        action: "directory_initialized",
        requestId: "directory:9",
      })
    ).toBeUndefined();
    expect(
      auditEventHref({
        tenantId: 53,
        action: "request_created",
        requestId: invoice.id,
      })
    ).toBe(`/tenant/workspace?tab=support&requestId=${invoice.id}&tenantId=53`);
  });
  it.each([
    "=SUM(1,2)",
    "+123",
    "-1",
    "@cmd",
    " \t=HYPERLINK(1)",
    "\tplain",
    "\rplain",
    "\nplain",
    "\uFEFF=cmd",
  ])("neutralises spreadsheet formula/control prefix %s", value =>
    expect(csvCell(value)).toBe(`"'${value}"`)
  );
  it("escapes quotes, commas, newlines and strips NUL without leaking columns", () => {
    expect(csvCell('A,"B"\nC\u0000')).toBe('"A,""B""\nC"');
    expect(csv(["x"], [["safe"]])).toBe('"x"\r\n"safe"\r\n');
  });
  it("excludes raw details, IPs and credentials from general audit export", () => {
    const row = {
      id: 5,
      tenantId: 53,
      userId: 9,
      action: "UPDATE_TENANT",
      resource: "tenant",
      resourceId: "53",
      createdAt: new Date(1796904000000),
      details: { reason: "PRIVATE_REASON", token: "PRIVATE_TOKEN" },
      ipAddress: "PRIVATE_IP",
    };
    const text = auditCsv([row]);
    expect(text).toContain("UPDATE_TENANT");
    expect(text).not.toMatch(
      /PRIVATE_REASON|PRIVATE_TOKEN|PRIVATE_IP|details|ipAddress/
    );
  });
  it("exports servicing event references, not free-text messages", () => {
    const row = {
      id: "event-1",
      tenantId: 53,
      actorUserId: 9,
      action: "reply",
      requestId: "request-1",
      createdAt: 1796904000000,
      message: "PRIVATE_MESSAGE",
    };
    expect(eventCsv([row])).toContain("request-1");
    expect(eventCsv([row])).not.toContain("PRIVATE_MESSAGE");
  });
  it("uses inclusive UTC days and literal case-insensitive action matches", () => {
    const row = {
      action: "INVOICE_issue",
      createdAt: Date.parse("2026-12-10T23:59:59.999Z"),
    };
    expect(matchesAudit(row, "ISSUE", "2026-12-10", "2026-12-10")).toBe(true);
    expect(matchesAudit(row, "settle", "", "")).toBe(false);
    expect(matchesAudit(row, ".*", "", "")).toBe(false);
    expect(matchesAudit(row, "", "2026-12-11", "")).toBe(false);
    expect(matchesAudit(row, "", "", "2026-12-09")).toBe(false);
    expect(matchesAudit({ ...row, createdAt: "invalid" }, "", "", "")).toBe(
      false
    );
  });
  it("does not invent missing dates or renewals", () => {
    expect(isoDate(null)).toBe("Not recorded");
    expect(isoDate(undefined)).toBe("Not recorded");
    expect(isoDate("bad-date")).toBe("Unavailable");
    expect(isoDate(0)).toBe("1970-01-01T00:00:00.000Z");
  });
});

describe("owner mutation preparation contracts", () => {
  it("requires a meaningful bounded reason", () => {
    expect(validReason("  meaningful audit reason  ")).toBe(true);
    expect(validReason("short")).toBe(false);
    expect(validReason("        ")).toBe(false);
    expect(validReason("x".repeat(501))).toBe(false);
  });
  it("produces UUID keys accepted by the shared strict APIs", () => {
    const idempotencyKey = newCommandKey("test");
    expect(idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(newCommandKey("test")).not.toBe(idempotencyKey);
    expect(
      invoiceCreateSchema.safeParse({
        tenantId: 53,
        period: "2026-12",
        amount: "1250.50",
        idempotencyKey,
      }).success
    ).toBe(true);
    expect(
      invoiceTransitionSchema.safeParse({
        id: invoice.id,
        expectedVersion: 3,
        action: "settle_sample",
        reason: "Explicit synthetic sample only",
        idempotencyKey,
      }).success
    ).toBe(true);
    expect(
      settingsSaveSchema.safeParse({
        tenantId: 53,
        expectedVersion: 0,
        reviewThreshold: 50,
        escalationThreshold: 80,
        inAppEnabled: false,
        reason: "Internal prototype preference only",
        idempotencyKey,
      }).success
    ).toBe(true);
  });
  it("source regression: owner layout gates children and links a real recipient inbox", () => {
    const source = readFileSync(
      resolve("client/src/components/AdminLayout.tsx"),
      "utf8"
    );
    expect(source).toContain("<OwnerGate>");
    expect(source).toContain("trpc.servicing.notifications.list.useQuery");
    expect(source).toContain("/tenant/approval-cases");
    expect(source).toContain("/tenant/workspace");
    expect(source).not.toMatch(/All Systems Operational|generateMock|99\.99/);
  });
  it("source regression: invoice lifecycle carries versions, stable review keys and synthetic labels", () => {
    const source = readFileSync(
      resolve("client/src/pages/Billing.tsx"),
      "utf8"
    );
    expect(source).toContain("expectedVersion: transition.invoice.version");
    expect(source).toContain("idempotencyKey: transition.idempotencyKey");
    expect(source).toContain("No payment is received");
    expect(source).not.toContain("trpc.billing.");
    expect(source).not.toMatch(/parseFloat|Math\.random/);
  });
  it("source regression: administration carries expected SQL timestamps and no quick role mutation", () => {
    const users = readFileSync(resolve("client/src/pages/Users.tsx"), "utf8");
    const tenants = readFileSync(
      resolve("client/src/pages/TenantDetail.tsx"),
      "utf8"
    );
    expect(users).toContain("trpc.users.updateMembership.useMutation");
    expect(users).toContain("expectedUpdatedAt: edit.expectedUpdatedAt");
    expect(users).not.toContain("trpc.users.updateRole");
    expect(tenants).toContain("subscriptionStartDate");
    expect(tenants).toContain("subscriptionEndDate");
    expect(tenants).toContain("expectedUpdatedAt");
    expect(tenants).not.toContain("Date.now() +");
  });
});
