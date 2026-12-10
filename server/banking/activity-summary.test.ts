import { describe, expect, it } from "vitest";
import type { ApprovalCase, CaseStatus } from "../../shared/banking";
import {
  approvalCasesCsv,
  decimalNgn,
  displayNgn,
  sampleActivityCsv,
  summarizeSampleSpending,
  type SampleActivity,
} from "../../shared/activity-summary";

const SAMPLE_HEADER = [
  "source",
  "date",
  "description",
  "category",
  "direction",
  "currency",
  "principal_ngn",
  "marked_for_review",
];
const CASE_HEADER = [
  "source",
  "case_id",
  "created_at_utc",
  "beneficiary",
  "status",
  "currency",
  "proposed_principal_ngn",
  "bank_money_moved",
];

function sample(overrides: Partial<SampleActivity> = {}): SampleActivity {
  return {
    id: "sample-private-id",
    name: "Shoprite Ikeja",
    category: "Groceries",
    date: "2026-12-09",
    direction: "debit",
    amountMinor: "1540001",
    review: false,
    ...overrides,
  };
}

function approval(overrides: Partial<ApprovalCase> = {}): ApprovalCase {
  return {
    id: "case-1",
    tenantId: 1,
    userId: 2,
    personId: "PRIVATE-PERSON",
    mode: "sandbox",
    status: "review",
    version: 1,
    envelope: {
      version: "1",
      currency: "NGN",
      tenantId: "PRIVATE-TENANT",
      customerRef: "PRIVATE-CUSTOMER",
      sourceAccountId: "0123456789",
      sourceLabel: "PRIVATE-SOURCE-LABEL",
      sourceMasked: "PRIVATE-SOURCE-MASKED",
      beneficiaryId: "PRIVATE-BENEFICIARY-ID",
      beneficiaryName: "Ada Obi",
      beneficiaryBank: "PRIVATE-BENEFICIARY-BANK",
      beneficiaryMasked: "PRIVATE-BENEFICIARY-MASKED",
      amountMinor: "2500001",
      feeMinor: "54321",
      totalMinor: "2554322",
      narration: "PRIVATE-NARRATION",
      timing: "now",
    },
    envelopeDigest: "PRIVATE-DIGEST",
    policy: {
      id: "PRIVATE-POLICY",
      version: "1",
      transactionBindingRequired: true,
      phishingResistanceRequired: true,
      requiredPeople: 1,
      attemptTtlMs: 60000,
      evidenceTtlMs: 60000,
      caseTtlMs: 60000,
      maxSwitches: 2,
      maxFailures: 3,
      maxAmountMinor: "999999999999",
    },
    createdAt: Date.parse("2026-12-08T23:15:00.123Z"),
    expiresAt: Date.parse("2026-12-09T00:15:00.000Z"),
    switchCount: 0,
    failureCount: 0,
    attempts: [
      {
        id: "PRIVATE-ATTEMPT",
        personId: "PRIVATE-ATTEMPT-PERSON",
        method: "hardware-key",
        generation: 1,
        challenge: "PRIVATE-CHALLENGE",
        envelopeDigest: "PRIVATE-ATTEMPT-DIGEST",
        expiresAt: 1,
        status: "accepted",
      },
    ],
    approvals: [
      {
        attemptId: "PRIVATE-ACCEPTED-ATTEMPT",
        personId: "PRIVATE-APPROVAL-PERSON",
        method: "hardware-key",
        acceptedAt: 1,
        expiresAt: 2,
        envelopeDigest: "PRIVATE-APPROVAL-DIGEST",
        proofRef: "PRIVATE-PROOF",
      },
    ],
    events: [
      {
        id: "PRIVATE-AUDIT-EVENT",
        type: "execution.confirmed",
        at: 1,
        actor: "PRIVATE-ACTOR",
        details: { signingKey: "PRIVATE-KEY", accountNumber: "9876543210" },
      },
    ],
    execution: {
      id: "PRIVATE-EXECUTION",
      status: "confirmed",
      reference: "PRIVATE-RECEIPT",
      dispatchedAt: 1,
      confirmedAt: 2,
    },
    ...overrides,
  };
}

/** Independent strict reader asserts that every cell is quoted and every record uses CRLF. */
function records(csv: string): string[][] {
  expect(csv.startsWith("\ufeff")).toBe(true);
  expect(csv.endsWith("\r\n")).toBe(true);
  let offset = 1;
  const output: string[][] = [];
  while (offset < csv.length) {
    const record: string[] = [];
    while (true) {
      expect(csv[offset++]).toBe('"');
      let cell = "";
      let closed = false;
      while (offset < csv.length) {
        const char = csv[offset++];
        if (char !== '"') cell += char;
        else if (csv[offset] === '"') {
          cell += '"';
          offset++;
        } else {
          closed = true;
          break;
        }
      }
      expect(closed).toBe(true);
      record.push(cell);
      if (csv[offset] === ",") {
        offset++;
        continue;
      }
      expect(csv.slice(offset, offset + 2)).toBe("\r\n");
      offset += 2;
      break;
    }
    output.push(record);
  }
  return output;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function forbiddenGetter(target: object, key: string) {
  Object.defineProperty(target, key, {
    enumerable: true,
    configurable: true,
    get() {
      throw new Error(`Forbidden export access: ${key}`);
    },
  });
}

describe("exact BigInt NGN formatting", () => {
  it.each([
    ["0", "0.00", "₦0.00"],
    ["1", "0.01", "₦0.01"],
    ["9", "0.09", "₦0.09"],
    ["10", "0.10", "₦0.10"],
    ["30", "0.30", "₦0.30"],
    ["99", "0.99", "₦0.99"],
    ["100", "1.00", "₦1.00"],
    ["101", "1.01", "₦1.01"],
    ["100001", "1000.01", "₦1,000.01"],
    ["000001", "0.01", "₦0.01"],
    ["9007199254740993", "90071992547409.93", "₦90,071,992,547,409.93"],
    [
      "99999999999999999999999999999999999999",
      "999999999999999999999999999999999999.99",
      "₦999,999,999,999,999,999,999,999,999,999,999,999.99",
    ],
  ])("formats %s exactly", (minor, decimal, display) => {
    expect(decimalNgn(minor)).toBe(decimal);
    expect(displayNgn(minor)).toBe(display);
  });

  it.each([
    "",
    "-1",
    "+1",
    "−1",
    "1.00",
    "1e3",
    "1,000",
    "1_000",
    " 1",
    "1 ",
    "1\n",
    "1\r",
    "\t1",
    "\ufeff1",
    "1\u0000",
    "NaN",
    "Infinity",
    "١",
    "１",
    "9".repeat(101),
  ])("rejects invalid or unbounded minor units %j in all helpers", minor => {
    expect(() => decimalNgn(minor)).toThrow(RangeError);
    expect(() => displayNgn(minor)).toThrow(RangeError);
    expect(() => sampleActivityCsv([sample({ amountMinor: minor })])).toThrow(
      RangeError
    );
    const row = approval();
    row.envelope.amountMinor = minor;
    expect(() => approvalCasesCsv([row])).toThrow(RangeError);
    expect(() =>
      summarizeSampleSpending([sample({ amountMinor: minor })])
    ).toThrow(RangeError);
    expect(() =>
      summarizeSampleSpending([
        sample({ amountMinor: minor, direction: "credit" }),
      ])
    ).toThrow(RangeError);
  });

  it("rejects runtime non-string amounts without coercion", () => {
    for (const minor of [null, undefined, 1, BigInt(1), {}, ["1"]]) {
      expect(() => decimalNgn(minor as string)).toThrow(RangeError);
      expect(() => displayNgn(minor as string)).toThrow(RangeError);
    }
  });

  it("accepts the bounded 100-digit value without precision loss", () => {
    expect(decimalNgn("9".repeat(100))).toBe(`${"9".repeat(98)}.99`);
  });
});

describe("strict allowlisted CSV export", () => {
  it("returns BOM and the quoted header only for empty sources", () => {
    expect(sampleActivityCsv([])).toBe(
      `\ufeff"${SAMPLE_HEADER.join('\",\"')}"\r\n`
    );
    expect(approvalCasesCsv([])).toBe(
      `\ufeff"${CASE_HEADER.join('\",\"')}"\r\n`
    );
    expect(records(sampleActivityCsv([]))).toEqual([SAMPLE_HEADER]);
    expect(records(approvalCasesCsv([]))).toEqual([CASE_HEADER]);
    expect(
      Array.from(Buffer.from(sampleActivityCsv([]), "utf8").subarray(0, 3))
    ).toEqual([239, 187, 191]);
  });

  it("exports sample principal and review flags, never sample IDs", () => {
    expect(
      records(
        sampleActivityCsv([
          sample(),
          sample({ direction: "credit", review: true, amountMinor: "1" }),
        ])
      )
    ).toEqual([
      SAMPLE_HEADER,
      [
        "Sample transaction",
        "2026-12-09",
        "Shoprite Ikeja",
        "Groceries",
        "debit",
        "NGN",
        "15400.01",
        "No",
      ],
      [
        "Sample transaction",
        "2026-12-09",
        "Shoprite Ikeja",
        "Groceries",
        "credit",
        "NGN",
        "0.01",
        "Yes",
      ],
    ]);
  });

  it("exports UTC case creation and proposed principal, not fee or total", () => {
    const row = approval();
    expect(records(approvalCasesCsv([row]))).toEqual([
      CASE_HEADER,
      [
        "Simulated approval case",
        "case-1",
        "2026-12-08T23:15:00.123Z",
        "Ada Obi",
        "review",
        "NGN",
        "25000.01",
        "No - disconnected preview",
      ],
    ]);
  });

  it("doubles quotes and preserves commas, Unicode, CRLF, CR and LF inside cells", () => {
    const original = 'O\'Brien, "Àdá" — 商店\r\nLagos\nAbuja\rKano 🛒';
    const csv = sampleActivityCsv([
      sample({ name: original, category: 'Food, "Ẹ̀kọ́"' }),
    ]);
    expect(csv).toContain(
      '"O\'Brien, ""Àdá"" — 商店\r\nLagos\nAbuja\rKano 🛒"'
    );
    expect(records(csv)[1][2]).toBe(original);
    expect(records(csv)[1][3]).toBe('Food, "Ẹ̀kọ́"');
    const row = approval({ id: 'case,"α"\r\nβ' });
    row.envelope.beneficiaryName = original;
    expect(records(approvalCasesCsv([row]))[1].slice(1, 4)).toEqual([
      'case,"α"\r\nβ',
      "2026-12-08T23:15:00.123Z",
      original,
    ]);
  });

  it("keeps huge exported principals exact", () => {
    const minor = "9007199254740993";
    expect(
      records(sampleActivityCsv([sample({ amountMinor: minor })]))[1][6]
    ).toBe("90071992547409.93");
    const row = approval();
    row.envelope.amountMinor = minor;
    expect(records(approvalCasesCsv([row]))[1][6]).toBe("90071992547409.93");
  });

  it("does not enumerate malicious hidden sample properties or read excluded IDs", () => {
    const row = sample();
    for (const key of [
      "id",
      "accountNumber",
      "proof",
      "challenge",
      "signingKey",
      "auditDetails",
      "toJSON",
    ])
      forbiddenGetter(row, key);
    expect(records(sampleActivityCsv([row]))[1]).toHaveLength(8);
    expect(summarizeSampleSpending([row]).totalMinor).toBe("1540001");
  });

  it("never reads case identifiers, proofs, keys, envelopes beyond their allowlist, or audit details", () => {
    const row = approval();
    for (const key of [
      "tenantId",
      "userId",
      "personId",
      "envelopeDigest",
      "policy",
      "attempts",
      "approvals",
      "events",
      "execution",
      "signingKey",
      "toJSON",
    ])
      forbiddenGetter(row, key);
    for (const key of [
      "tenantId",
      "customerRef",
      "sourceAccountId",
      "sourceLabel",
      "sourceMasked",
      "beneficiaryId",
      "beneficiaryBank",
      "beneficiaryMasked",
      "feeMinor",
      "totalMinor",
      "narration",
      "fullAccountNumber",
      "toJSON",
    ])
      forbiddenGetter(row.envelope, key);
    expect(records(approvalCasesCsv([row]))[1]).toEqual([
      "Simulated approval case",
      "case-1",
      "2026-12-08T23:15:00.123Z",
      "Ada Obi",
      "review",
      "NGN",
      "25000.01",
      "No - disconnected preview",
    ]);
  });

  it("omits planted secrets from ordinary enumerable properties and nested evidence", () => {
    const row = approval();
    Object.assign(row, {
      signingKey: "SECRET-SIGNING-KEY",
      fullAccountNumber: "SECRET-FULL-ACCOUNT",
    });
    const csv = approvalCasesCsv([row]);
    for (const secret of [
      "PRIVATE-",
      "SECRET-",
      "0123456789",
      "9876543210",
      "54321",
      "2554322",
      "hardware-key",
      "execution.confirmed",
    ])
      expect(csv).not.toContain(secret);
    const extra = Object.assign(sample(), {
      account: "SECRET-ACCOUNT",
      proof: "SECRET-PROOF",
    });
    expect(sampleActivityCsv([extra])).not.toMatch(/SECRET-|sample-private-id/);
  });

  it.each([
    "review",
    "awaiting_approval",
    "approved",
    "outcome_unknown",
    "confirmed",
    "cancelled",
    "expired",
  ] satisfies CaseStatus[])(
    "keeps raw %s status without inferring bank confirmation in either mode",
    status => {
      for (const mode of ["sandbox", "disconnected"] as const) {
        const row = approval({ status, mode });
        const values = records(approvalCasesCsv([row]))[1];
        expect(values[0]).toBe(
          mode === "sandbox"
            ? "Simulated approval case"
            : "Disconnected approval case"
        );
        expect(values[4]).toBe(status);
        expect(values[7]).toBe("No - disconnected preview");
        expect(values).toHaveLength(8);
      }
    }
  );

  it("preserves input ordering and leaves frozen rows and nested cases unchanged", () => {
    const samples = deepFreeze([
      sample({ name: "Z first", date: "2026-12-09" }),
      sample({ name: "A second", date: "2026-12-05" }),
    ]);
    const cases = deepFreeze([
      approval({ id: "z" }),
      approval({ id: "a", status: "confirmed" }),
    ]);
    const before = JSON.stringify({ samples, cases });
    for (let i = 0; i < 3; i++) {
      expect(
        records(sampleActivityCsv(samples))
          .slice(1)
          .map(row => row[2])
      ).toEqual(["Z first", "A second"]);
      expect(
        records(approvalCasesCsv(cases))
          .slice(1)
          .map(row => row[1])
      ).toEqual(["z", "a"]);
    }
    expect(JSON.stringify({ samples, cases })).toBe(before);
  });
});

describe("spreadsheet formula-injection prevention without text loss", () => {
  it.each([
    "=1+1",
    "+SUM(A1:A2)",
    "-2+3",
    "@SUM(A1:A2)",
    " =1",
    "  +1",
    "\u00a0-1",
    "\u2003@1",
    "\u3000=1",
    "\u202f+1",
    "\t=1",
    "\r+1",
    "\n-1",
    "\r\n@1",
    " \t\r\n=1",
    "\u0000=1",
    "\u000b+1",
    "\u001f-1",
    "\u007f@1",
    "\u0085=1",
    "\ufeff=1",
    " \ufeff+1",
    "\ufeff \t@1",
    "\u200b=1",
    "\u200e-1",
    "\u2060+1",
    "\u202e@1",
    "\tordinary",
    "\rordinary",
    "\nordinary",
    " \u0000ordinary",
    "\ufeffordinary",
    '=HYPERLINK("https://example.invalid", "click"),\r\nα',
  ])(
    "neutralizes dangerous initial content %j across every free-text CSV column",
    text => {
      const sampleValues = records(
        sampleActivityCsv([sample({ date: text, name: text, category: text })])
      )[1];
      for (const index of [1, 2, 3])
        expect(sampleValues[index]).toBe(`'${text}`);
      const row = approval({ id: text });
      row.envelope.beneficiaryName = text;
      const caseValues = records(approvalCasesCsv([row]))[1];
      expect(caseValues[1]).toBe(`'${text}`);
      expect(caseValues[3]).toBe(`'${text}`);
    }
  );

  it("neutralizes every leading ASCII/C1 control, including after spaces", () => {
    const controls = [
      ...Array.from({ length: 32 }, (_, i) => String.fromCharCode(i)),
      ...Array.from({ length: 33 }, (_, i) => String.fromCharCode(127 + i)),
    ];
    for (const control of controls) {
      for (const text of [`${control}ordinary`, ` ${control}=1`]) {
        expect(records(sampleActivityCsv([sample({ name: text })]))[1][2]).toBe(
          `'${text}`
        );
      }
    }
  });

  it.each([
    "Ordinary",
    "  Ordinary  ",
    " Àdá",
    "O'Brien",
    "'already text",
    "A+B",
    "C-1",
    "mail@example",
    "value=1",
    "商店",
    "",
    "Name\n=1",
  ])("does not alter safe initial text %j", text => {
    expect(records(sampleActivityCsv([sample({ name: text })]))[1][2]).toBe(
      text
    );
    const row = approval();
    row.envelope.beneficiaryName = text;
    expect(records(approvalCasesCsv([row]))[1][3]).toBe(text);
  });
});

describe("deterministic debit-only sample spending", () => {
  it("returns zero counts and no groups for no rows", () => {
    expect(summarizeSampleSpending([])).toEqual({
      totalMinor: "0",
      debitCount: 0,
      creditCount: 0,
      groups: [],
    });
  });

  it("counts credits without adding them or creating spending groups", () => {
    expect(
      summarizeSampleSpending([
        sample({
          direction: "credit",
          category: "Salary",
          amountMinor: "9007199254740993",
        }),
        sample({ direction: "credit", category: "Gift", amountMinor: "1" }),
      ])
    ).toEqual({ totalMinor: "0", debitCount: 0, creditCount: 2, groups: [] });
  });

  it("totals debit principal only, includes review-marked debits, and sorts highest amount then literal label", () => {
    expect(
      summarizeSampleSpending([
        sample({ category: "Transport", amountMinor: "101" }),
        sample({ category: "Food", amountMinor: "30", review: true }),
        sample({ category: "Food", amountMinor: "70" }),
        sample({ category: "Bills", amountMinor: "100" }),
        sample({
          category: "Food",
          direction: "credit",
          amountMinor: "999999999999999999",
        }),
      ])
    ).toEqual({
      totalMinor: "301",
      debitCount: 4,
      creditCount: 1,
      groups: [
        { label: "Transport", amountMinor: "101", count: 1, basisPoints: 3355 },
        { label: "Bills", amountMinor: "100", count: 1, basisPoints: 3322 },
        { label: "Food", amountMinor: "100", count: 2, basisPoints: 3322 },
      ],
    });
  });

  it("does not lose a cent when aggregating or comparing values above Number.MAX_SAFE_INTEGER", () => {
    expect(
      summarizeSampleSpending([
        sample({ category: "A smaller", amountMinor: "9007199254740992" }),
        sample({ category: "Z larger", amountMinor: "9007199254740993" }),
      ])
    ).toEqual({
      totalMinor: "18014398509481985",
      debitCount: 2,
      creditCount: 0,
      groups: [
        {
          label: "Z larger",
          amountMinor: "9007199254740993",
          count: 1,
          basisPoints: 5000,
        },
        {
          label: "A smaller",
          amountMinor: "9007199254740992",
          count: 1,
          basisPoints: 4999,
        },
      ],
    });
  });

  it("uses integer floor shares without rounding or renormalizing", () => {
    const result = summarizeSampleSpending(
      ["C", "A", "B"].map(category => sample({ category, amountMinor: "1" }))
    );
    expect(result.totalMinor).toBe("3");
    expect(
      result.groups.map(group => [group.label, group.basisPoints])
    ).toEqual([
      ["A", 3333],
      ["B", 3333],
      ["C", 3333],
    ]);
    expect(
      result.groups.every(group => Number.isInteger(group.basisPoints))
    ).toBe(true);
  });

  it("handles zero debit totals without dividing by zero and retains counted zero groups", () => {
    expect(
      summarizeSampleSpending([
        sample({ category: "B", amountMinor: "0" }),
        sample({ category: "A", amountMinor: "000" }),
        sample({ category: "A", direction: "credit", amountMinor: "50" }),
      ])
    ).toEqual({
      totalMinor: "0",
      debitCount: 2,
      creditCount: 1,
      groups: [
        { label: "A", amountMinor: "0", count: 1, basisPoints: 0 },
        { label: "B", amountMinor: "0", count: 1, basisPoints: 0 },
      ],
    });
  });

  it("retains empty, case-sensitive, Unicode and prototype-like category labels literally", () => {
    const labels = [
      "constructor",
      "__proto__",
      "food",
      "Food",
      "Àdá",
      "",
      " Food",
      "e\u0301",
      "é",
    ];
    const result = summarizeSampleSpending(
      labels.map(category => sample({ category, amountMinor: "1" }))
    );
    expect(result.groups.map(group => group.label)).toEqual([
      "",
      " Food",
      "Food",
      "__proto__",
      "constructor",
      "e\u0301",
      "food",
      "Àdá",
      "é",
    ]);
    expect(
      result.groups.every(
        group => group.amountMinor === "1" && group.count === 1
      )
    ).toBe(true);
  });

  it("returns exact totals even when the sum exceeds the per-value digit bound", () => {
    const value = "9".repeat(100);
    expect(
      summarizeSampleSpending([
        sample({ amountMinor: value }),
        sample({ amountMinor: value }),
      ])
    ).toEqual({
      totalMinor: `1${"9".repeat(99)}8`,
      debitCount: 2,
      creditCount: 0,
      groups: [
        {
          label: "Groceries",
          amountMinor: `1${"9".repeat(99)}8`,
          count: 2,
          basisPoints: 10000,
        },
      ],
    });
  });

  it("is independent of input ordering, does not mutate frozen rows, and returns fresh groups", () => {
    const rows = deepFreeze([
      sample({ category: "Z", amountMinor: "3" }),
      sample({ category: "A", amountMinor: "3" }),
      sample({ category: "A", amountMinor: "1" }),
      sample({ direction: "credit", amountMinor: "100" }),
    ]);
    const before = JSON.stringify(rows);
    const first = summarizeSampleSpending(rows);
    expect(summarizeSampleSpending([...rows].reverse())).toEqual(first);
    expect(summarizeSampleSpending(rows)).toEqual(first);
    first.groups[0].label = "Changed output";
    first.groups.push({
      label: "Fake",
      amountMinor: "100",
      count: 1,
      basisPoints: 10000,
    });
    expect(
      summarizeSampleSpending(rows).groups.map(group => group.label)
    ).toEqual(["A", "Z"]);
    expect(JSON.stringify(rows)).toBe(before);
  });
});
