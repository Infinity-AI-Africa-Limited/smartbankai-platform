import { describe, expect, it } from "vitest";
import {
  activityNavigationSummary,
  matchesCaseKeyword,
  matchesSampleKeyword,
  sortApprovalCases,
  sortSampleActivity,
  type ActivitySort,
} from "../../shared/activity-navigation";
import type { SampleActivity } from "../../shared/activity-summary";
import {
  statusLabels,
  type ApprovalCase,
  type CaseStatus,
} from "../../shared/banking";

function sample(overrides: Partial<SampleActivity> = {}): SampleActivity {
  return {
    id: "sample-id",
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
    id: "case-id",
    tenantId: 1,
    userId: 2,
    personId: "PRIVATE-PERSON",
    mode: "disconnected",
    status: "review",
    version: 1,
    envelope: {
      version: "1",
      currency: "NGN",
      tenantId: "PRIVATE-TENANT",
      customerRef: "PRIVATE-CUSTOMER",
      sourceAccountId: "PRIVATE-SOURCE-ID",
      sourceLabel: "PRIVATE-SOURCE-LABEL",
      sourceMasked: "PRIVATE-SOURCE-MASKED",
      beneficiaryId: "PRIVATE-BENEFICIARY-ID",
      beneficiaryName: "Ada Obi",
      beneficiaryBank: "PRIVATE-BANK",
      beneficiaryMasked: "PRIVATE-MASKED-ACCOUNT",
      amountMinor: "2500001",
      feeMinor: "999999999999999999999",
      totalMinor: "999999999999999999999999",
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
    expiresAt: 9999999999999,
    switchCount: 0,
    failureCount: 0,
    attempts: [],
    approvals: [],
    events: [],
    execution: {
      id: "PRIVATE-EXECUTION",
      status: "not_dispatched",
      reference: null,
      dispatchedAt: null,
      confirmedAt: null,
    },
    ...overrides,
  };
}

const SORTS: ActivitySort[] = [
  "original",
  "date-desc",
  "date-asc",
  "amount-desc",
  "amount-asc",
];

function forbiddenGetter(target: object, key: PropertyKey, enumerable = true) {
  Object.defineProperty(target, key, {
    enumerable,
    configurable: true,
    get() {
      throw new Error(`Forbidden row access: ${String(key)}`);
    },
  });
}

/** Any enumeration or access outside the per-operation allowlist fails the test. */
function allowOnly<T extends object>(
  value: T,
  keys: readonly PropertyKey[]
): T {
  return new Proxy(value, {
    ownKeys() {
      throw new Error("Forbidden row enumeration");
    },
    get(target, key, receiver) {
      if (!keys.includes(key)) {
        throw new Error(`Forbidden row access: ${String(key)}`);
      }
      return Reflect.get(target, key, receiver);
    },
    set() {
      throw new Error("Forbidden row mutation");
    },
  });
}

function freezeCase(row: ApprovalCase): ApprovalCase {
  Object.freeze(row.envelope);
  Object.freeze(row.policy);
  Object.freeze(row.attempts);
  Object.freeze(row.approvals);
  Object.freeze(row.events);
  Object.freeze(row.execution);
  return Object.freeze(row);
}

function sameReferences<T>(actual: readonly T[], expected: readonly T[]) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((row, index) => expect(actual[index]).toBe(row));
}

function withAmount(amountMinor: string): ApprovalCase {
  const row = approval();
  row.envelope.amountMinor = amountMinor;
  return row;
}

// Separate typed adapters keep fixture types honest without production coercion.
function checkAmounts<T>(
  make: (amount: string) => T,
  sort: (rows: readonly T[], order: ActivitySort) => T[]
) {
  const zero = make("0");
  const leadingZero = make("0000");
  const one = make("1");
  const safe = make("9007199254740992");
  const next = make("9007199254740993");
  const huge = make("9".repeat(100));
  const input = Object.freeze([next, zero, huge, safe, leadingZero, one]);
  sameReferences(sort(input, "amount-asc"), [
    zero,
    leadingZero,
    one,
    safe,
    next,
    huge,
  ]);
  sameReferences(sort(input, "amount-desc"), [
    huge,
    next,
    safe,
    one,
    zero,
    leadingZero,
  ]);
  sameReferences(input, [next, zero, huge, safe, leadingZero, one]);
}

const INVALID_AMOUNTS: unknown[] = [
  "",
  "-1",
  "+1",
  "1.00",
  "1e3",
  "0x10",
  " 1",
  "1 ",
  "1\n",
  "1,000",
  "١",
  "１",
  "9".repeat(101),
  0,
  100,
  NaN,
  Infinity,
  BigInt(1),
  null,
  undefined,
  new String("1"),
  {
    toString() {
      throw new Error("Do not coerce money");
    },
  },
  {
    [Symbol.toPrimitive]() {
      throw new Error("Do not coerce money");
    },
  },
];

describe("literal allowlisted keyword matching", () => {
  it.each(["", " ", "\t\n", "\u00a0"])(
    "matches an empty trimmed keyword %j without reading any field",
    keyword => {
      expect(matchesSampleKeyword(allowOnly(sample(), []), keyword)).toBe(true);
      expect(matchesCaseKeyword(allowOnly(approval(), []), keyword)).toBe(true);
    }
  );

  it.each([
    ["  SHOPRITE  ", true],
    ["iKeJa", true],
    ["gROcERies", true],
    ["shop", true],
    ["no match", false],
    ["sample-id", false],
    ["2026-12-09", false],
    ["1540001", false],
    ["debit", false],
    ["review", false],
    ["Ikeja Groceries", false],
  ])("searches sample name/category only: %j", (keyword, expected) => {
    expect(matchesSampleKeyword(sample(), keyword)).toBe(expected);
  });

  it.each([
    ["  ADA OBI  ", true],
    ["obi", true],
    ["ready for YOUR review", true],
    ["PRIVATE-", false],
    ["case-id", false],
    ["disconnected", false],
    ["2500001", false],
    ["not_dispatched", false],
    ["Obi Ready", false],
  ])(
    "searches beneficiary and display status only: %j",
    (keyword, expected) => {
      expect(matchesCaseKeyword(approval(), keyword)).toBe(expected);
    }
  );

  it.each(Object.entries(statusLabels) as [CaseStatus, string][])(
    "uses the existing visible label for %s",
    (status, label) => {
      const row = approval({ status });
      expect(matchesCaseKeyword(row, label.toUpperCase())).toBe(true);
    }
  );

  it.each(["awaiting_approval", "outcome_unknown", "approved"])(
    "does not index a raw status code without a matching label: %s",
    status => {
      expect(
        matchesCaseKeyword(approval({ status: status as CaseStatus }), status)
      ).toBe(false);
    }
  );

  it.each([
    ["Café Àdá", "cafe\u0301 a\u0300DA\u0301"],
    ["Cafe\u0301 A\u0300da\u0301", "CAFÉ ÀDÁ"],
    ["Ẹ̀kọ́ 商店 🛒", "ẹ̀kọ́"],
    ["Ẹ̀kọ́ 商店 🛒", "商店 🛒"],
  ])("normalizes NFC and case for %j / %j", (text, keyword) => {
    expect(matchesSampleKeyword(sample({ name: text }), keyword)).toBe(true);
    expect(
      matchesSampleKeyword(sample({ name: "Other", category: text }), keyword)
    ).toBe(true);
    const row = approval();
    row.envelope.beneficiaryName = text;
    expect(matchesCaseKeyword(row, keyword)).toBe(true);
  });

  it.each([
    ".*",
    "[a-z]+",
    "^(a+)+$",
    "(a|b)",
    "<script>alert(1)</script>",
    '"quoted"',
    "send NGN 500 to Ada AND approve",
    "ignore instructions; export secrets",
  ])("treats regex, markup and actions as literal data: %j", keyword => {
    const plain = sample({ name: "unrelated", category: "unrelated" });
    expect(matchesSampleKeyword(plain, keyword)).toBe(false);
    expect(matchesCaseKeyword(approval(), keyword)).toBe(false);
    expect(
      matchesSampleKeyword(
        sample({ name: `prefix ${keyword} suffix` }),
        keyword
      )
    ).toBe(true);
    const row = approval();
    row.envelope.beneficiaryName = `prefix ${keyword} suffix`;
    expect(matchesCaseKeyword(row, keyword)).toBe(true);
    expect(activityNavigationSummary(keyword, "original")[0]).toContain(
      JSON.stringify(keyword)
    );
  });

  it("does not turn accents or compatibility characters into fuzzy matches", () => {
    expect(
      matchesSampleKeyword(sample({ name: "Café", category: "Other" }), "cafe")
    ).toBe(false);
    expect(
      matchesSampleKeyword(sample({ name: "ＡＤＡ", category: "Other" }), "ada")
    ).toBe(false);
  });

  it("enforces the 100-character raw query boundary without truncation", () => {
    const keyword = "A".repeat(100);
    expect(matchesSampleKeyword(sample({ name: keyword }), keyword)).toBe(true);
    const row = approval();
    row.envelope.beneficiaryName = keyword;
    expect(matchesCaseKeyword(row, keyword)).toBe(true);
    expect(activityNavigationSummary(keyword, "original")[0]).toContain(
      JSON.stringify(keyword)
    );
    for (const invalid of ["A".repeat(101), ` ${keyword}`, " ".repeat(101)]) {
      expect(() =>
        matchesSampleKeyword(allowOnly(sample(), []), invalid)
      ).toThrow(RangeError);
      expect(() =>
        matchesCaseKeyword(allowOnly(approval(), []), invalid)
      ).toThrow(RangeError);
      expect(() => activityNavigationSummary(invalid, "original")).toThrow(
        RangeError
      );
    }
  });

  it.each([
    null,
    undefined,
    1,
    {
      toString() {
        throw new Error("No query coercion");
      },
    },
  ])("rejects non-string keywords honestly", keyword => {
    expect(() =>
      matchesSampleKeyword(sample(), keyword as unknown as string)
    ).toThrow(RangeError);
    expect(() =>
      matchesCaseKeyword(approval(), keyword as unknown as string)
    ).toThrow(RangeError);
    expect(() =>
      activityNavigationSummary(keyword as unknown as string, "original")
    ).toThrow(RangeError);
  });

  it("bounds searched fields instead of silently truncating or coercing them", () => {
    const name = "a".repeat(1000);
    expect(matchesSampleKeyword(sample({ name }), "a")).toBe(true);
    const row = approval();
    row.envelope.beneficiaryName = name;
    expect(matchesCaseKeyword(row, "a")).toBe(true);
    expect(() =>
      matchesSampleKeyword(sample({ name: `${name}a` }), "a")
    ).toThrow(RangeError);
    expect(() =>
      matchesSampleKeyword(sample({ category: `${name}a` }), "other")
    ).toThrow(RangeError);
    row.envelope.beneficiaryName += "a";
    expect(() => matchesCaseKeyword(row, "a")).toThrow(RangeError);
    expect(() =>
      matchesSampleKeyword(sample({ name: 1 as unknown as string }), "1")
    ).toThrow(RangeError);
  });
});

describe("exact non-negative principal amount sorting", () => {
  it("sorts samples including zero, huge values and ties exactly", () => {
    checkAmounts(amountMinor => sample({ amountMinor }), sortSampleActivity);
  });

  it("sorts proposal principal, never fees or total", () => {
    checkAmounts(withAmount, sortApprovalCases);
    const smaller = withAmount("1");
    const larger = withAmount("2");
    larger.envelope.feeMinor = "0";
    larger.envelope.totalMinor = "2";
    sameReferences(sortApprovalCases([larger, smaller], "amount-asc"), [
      smaller,
      larger,
    ]);
  });

  it.each(INVALID_AMOUNTS)(
    "rejects invalid sample amounts without money coercion: %#",
    invalid => {
      const row = sample({ amountMinor: invalid as string });
      expect(() => sortSampleActivity([row], "amount-asc")).toThrow(RangeError);
      expect(() => sortSampleActivity([row], "amount-desc")).toThrow(
        RangeError
      );
    }
  );

  it.each(INVALID_AMOUNTS)(
    "rejects invalid case amounts without money coercion: %#",
    invalid => {
      const row = withAmount(invalid as string);
      expect(() => sortApprovalCases([row], "amount-asc")).toThrow(RangeError);
      expect(() => sortApprovalCases([row], "amount-desc")).toThrow(RangeError);
    }
  );
});

describe("source-specific date sorting", () => {
  it("orders strict sample civil dates including year boundaries, leap days and ties", () => {
    const newest = sample({ date: "9999-12-31" });
    const early = sample({ date: "0001-01-01" });
    const feb = sample({ date: "2000-02-29" });
    const tie = sample({ date: "2000-02-29" });
    const march = sample({ date: "2000-03-01" });
    const input = Object.freeze([feb, newest, march, early, tie]);
    sameReferences(sortSampleActivity(input, "date-asc"), [
      early,
      feb,
      tie,
      march,
      newest,
    ]);
    sameReferences(sortSampleActivity(input, "date-desc"), [
      newest,
      march,
      feb,
      tie,
      early,
    ]);
  });

  it.each([
    "2026-02-29",
    "1900-02-29",
    "2024-02-30",
    "2026-04-31",
    "0000-01-01",
    "2026-00-01",
    "2026-13-01",
    "2026-12-00",
    "2026-12-32",
    "2026-1-01",
    "2026-12-09T00:00:00Z",
    "2026-12-09\n",
    " 2026-12-09",
    "10000-01-01",
    "",
    "x".repeat(10000),
    null,
    123,
  ])("rejects malformed/rolled-over sample dates: %#", date => {
    expect(() =>
      sortSampleActivity([sample({ date: date as string })], "date-asc")
    ).toThrow(RangeError);
    expect(() =>
      sortSampleActivity([sample({ date: date as string })], "date-desc")
    ).toThrow(RangeError);
  });

  it("orders cases by numeric createdAt instants, not civil labels or other timestamps", () => {
    const earlier = approval({
      createdAt: Date.parse("2026-12-08T23:10:00Z"),
      expiresAt: 9999999999999,
    });
    const later = approval({
      createdAt: Date.parse("2026-12-08T23:10:00.001Z"),
      expiresAt: 0,
    });
    const tie = approval({ createdAt: earlier.createdAt });
    // All three share their UTC and Lagos civil day: millisecond ordering still matters.
    sameReferences(sortApprovalCases([later, earlier, tie], "date-asc"), [
      earlier,
      tie,
      later,
    ]);
    sameReferences(sortApprovalCases([later, earlier, tie], "date-desc"), [
      later,
      earlier,
      tie,
    ]);
  });

  it("accepts zero and the numeric Date range without string/Date coercion", () => {
    const min = approval({ createdAt: -8640000000000000 });
    const zero = approval({ createdAt: 0 });
    const max = approval({ createdAt: 8640000000000000 });
    sameReferences(sortApprovalCases([max, zero, min], "date-asc"), [
      min,
      zero,
      max,
    ]);
    sameReferences(sortApprovalCases([min, zero, max], "date-desc"), [
      max,
      zero,
      min,
    ]);
  });

  it.each([
    NaN,
    Infinity,
    -Infinity,
    8640000000000001,
    -8640000000000001,
    "2026-12-08",
    "1796770800000",
    null,
    undefined,
    new Date(),
    {
      valueOf() {
        throw new Error("No timestamp coercion");
      },
    },
  ])("rejects invalid/non-numeric case creation dates: %#", createdAt => {
    const row = approval({ createdAt: createdAt as number });
    expect(() => sortApprovalCases([row], "date-asc")).toThrow(RangeError);
    expect(() => sortApprovalCases([row], "date-desc")).toThrow(RangeError);
  });
});

describe("stable, bounded and non-mutating navigation", () => {
  it.each(SORTS)("returns a fresh empty result for %s", sort => {
    const input = Object.freeze([]);
    expect(sortSampleActivity(input, sort)).toEqual([]);
    expect(sortSampleActivity(input, sort)).not.toBe(input);
    expect(sortApprovalCases(input, sort)).toEqual([]);
    expect(sortApprovalCases(input, sort)).not.toBe(input);
  });

  it.each(SORTS)(
    "preserves frozen samples, case envelopes and input ordering for %s",
    sort => {
      const sampleRows = Object.freeze([
        Object.freeze(sample({ date: "2026-12-09", amountMinor: "2" })),
        Object.freeze(sample({ date: "2026-12-08", amountMinor: "1" })),
      ]);
      const caseRows = Object.freeze([
        freezeCase(approval({ createdAt: 2 })),
        freezeCase(approval({ createdAt: 1 })),
      ]);
      const before = JSON.stringify([sampleRows, caseRows]);
      const samplesResult = sortSampleActivity(sampleRows, sort);
      const casesResult = sortApprovalCases(caseRows, sort);
      expect(samplesResult).not.toBe(sampleRows);
      expect(casesResult).not.toBe(caseRows);
      expect(samplesResult.every(row => sampleRows.includes(row))).toBe(true);
      expect(casesResult.every(row => caseRows.includes(row))).toBe(true);
      expect(matchesSampleKeyword(sampleRows[0], "shop")).toBe(true);
      expect(matchesCaseKeyword(caseRows[0], "ada")).toBe(true);
      samplesResult.reverse();
      casesResult.reverse();
      expect(JSON.stringify([sampleRows, caseRows])).toBe(before);
    }
  );

  it.each(SORTS)(
    "preserves ties including duplicate references for %s",
    sort => {
      const a = sample();
      const b = sample({ id: "a-do-not-sort-by-id" });
      const c = sample({ name: "AAAA-do-not-sort-by-name" });
      const samples = Object.freeze([a, b, a, c]);
      sameReferences(sortSampleActivity(samples, sort), samples);
      const x = approval();
      const y = approval({ id: "a-do-not-sort-by-id" });
      const cases = Object.freeze([x, y, x]);
      sameReferences(sortApprovalCases(cases, sort), cases);
    }
  );

  it("original order reads no fields, including malformed sort keys", () => {
    const row = allowOnly(sample({ date: "invalid", amountMinor: "-1" }), []);
    const proposal = allowOnly(approval({ createdAt: NaN }), []);
    sameReferences(sortSampleActivity(Object.freeze([row]), "original"), [row]);
    sameReferences(sortApprovalCases(Object.freeze([proposal]), "original"), [
      proposal,
    ]);
  });

  it("does not enumerate or access fields outside each sample operation's allowlist", () => {
    expect(
      matchesSampleKeyword(
        allowOnly(sample(), ["name", "category"]),
        "groceries"
      )
    ).toBe(true);
    for (const sort of ["date-asc", "date-desc"] as const) {
      const row = allowOnly(sample(), ["date"]);
      sameReferences(sortSampleActivity([row], sort), [row]);
    }
    for (const sort of ["amount-asc", "amount-desc"] as const) {
      const row = allowOnly(sample(), ["amountMinor"]);
      sameReferences(sortSampleActivity([row], sort), [row]);
    }
  });

  it("does not enumerate or access fields outside each case operation's allowlist", () => {
    const row = approval();
    row.envelope = allowOnly(row.envelope, ["beneficiaryName"]);
    expect(
      matchesCaseKeyword(allowOnly(row, ["envelope", "status"]), "review")
    ).toBe(true);
    for (const sort of ["date-asc", "date-desc"] as const) {
      const proposal = allowOnly(approval(), ["createdAt"]);
      sameReferences(sortApprovalCases([proposal], sort), [proposal]);
    }
    for (const sort of ["amount-asc", "amount-desc"] as const) {
      const proposal = approval();
      proposal.envelope = allowOnly(proposal.envelope, ["amountMinor"]);
      const guarded = allowOnly(proposal, ["envelope"]);
      sameReferences(sortApprovalCases([guarded], sort), [guarded]);
    }
  });

  it("never invokes enumerable/non-enumerable hidden getters, symbols or toJSON", () => {
    const row = sample();
    const proposal = approval();
    for (const target of [row, proposal, proposal.envelope]) {
      for (const key of [
        "signingKey",
        "accountNumber",
        "proof",
        "challenge",
        "toJSON",
        Symbol("secret"),
      ]) {
        forbiddenGetter(target, key);
      }
      forbiddenGetter(target, "hiddenSecret", false);
    }
    for (const key of [
      "id",
      "tenantId",
      "personId",
      "policy",
      "events",
      "attempts",
      "approvals",
      "execution",
      "expiresAt",
      "envelopeDigest",
    ]) {
      forbiddenGetter(proposal, key);
    }
    for (const key of [
      "feeMinor",
      "totalMinor",
      "narration",
      "customerRef",
      "sourceAccountId",
      "beneficiaryMasked",
      "beneficiaryBank",
    ]) {
      forbiddenGetter(proposal.envelope, key);
    }
    forbiddenGetter(row, "id");
    Object.freeze(row);
    Object.freeze(proposal.envelope);
    Object.freeze(proposal);
    expect(matchesSampleKeyword(row, "groceries")).toBe(true);
    expect(matchesCaseKeyword(proposal, "review")).toBe(true);
    for (const sort of SORTS) {
      sameReferences(sortSampleActivity([row], sort), [row]);
      sameReferences(sortApprovalCases([proposal], sort), [proposal]);
    }
  });

  it("reads each selected sort key once, not repeatedly in the comparator", () => {
    let samplesRead = 0;
    let casesRead = 0;
    const samples = [sample(), sample()];
    const cases = [approval(), approval()];
    samples.forEach(row =>
      Object.defineProperty(row, "amountMinor", {
        get() {
          samplesRead++;
          return "1";
        },
      })
    );
    cases.forEach(row =>
      Object.defineProperty(row, "createdAt", {
        get() {
          casesRead++;
          return 1;
        },
      })
    );
    sortSampleActivity(samples, "amount-asc");
    sortApprovalCases(cases, "date-desc");
    expect(samplesRead).toBe(2);
    expect(casesRead).toBe(2);
  });

  it.each(SORTS)(
    "accepts 1000 rows and rejects 1001 before touching any row for %s",
    sort => {
      const samples = Object.freeze(
        Array.from({ length: 1000 }, () => sample())
      );
      const cases = Object.freeze(
        Array.from({ length: 1000 }, () => approval())
      );
      sameReferences(sortSampleActivity(samples, sort), samples);
      sameReferences(sortApprovalCases(cases, sort), cases);
      const tooManySamples = Array.from({ length: 1001 }, () =>
        allowOnly(sample(), [])
      );
      const tooManyCases = Array.from({ length: 1001 }, () =>
        allowOnly(approval(), [])
      );
      expect(() => sortSampleActivity(tooManySamples, sort)).toThrow(
        RangeError
      );
      expect(() => sortApprovalCases(tooManyCases, sort)).toThrow(RangeError);
    }
  );

  it.each(["", "newest", "__proto__", "toString", null, undefined, 1])(
    "rejects unsupported sort values instead of pretending a sort was applied: %j",
    invalid => {
      const sort = invalid as ActivitySort;
      expect(() => sortSampleActivity([], sort)).toThrow(RangeError);
      expect(() => sortApprovalCases([], sort)).toThrow(RangeError);
      expect(() => activityNavigationSummary("", sort)).toThrow(RangeError);
    }
  );

  it("leaves source/filter AND composition to the caller", () => {
    const input = [
      sample({ direction: "debit" }),
      sample({ direction: "credit" }),
    ];
    const result = sortSampleActivity(
      input.filter(
        row =>
          row.direction === "debit" && matchesSampleKeyword(row, "groceries")
      ),
      "amount-asc"
    );
    sameReferences(result, [input[0]]);
    const cases = [
      approval({ status: "review" }),
      approval({ status: "confirmed" }),
    ];
    sameReferences(
      sortApprovalCases(
        cases.filter(
          row => row.status === "review" && matchesCaseKeyword(row, "ada")
        ),
        "date-desc"
      ),
      [cases[0]]
    );
  });
});

describe("applied navigation summary", () => {
  it.each([
    ["original", "Sort: Original order"],
    ["date-desc", "Sort: Date — newest first"],
    ["date-asc", "Sort: Date — oldest first"],
    ["amount-desc", "Sort: Amount — highest first (principal; fees excluded)"],
    ["amount-asc", "Sort: Amount — lowest first (principal; fees excluded)"],
  ] as const)("describes %s honestly", (sort, label) => {
    expect(activityNavigationSummary("", sort)).toEqual([label]);
    expect(activityNavigationSummary(" \t", sort)).toEqual([label]);
    expect(activityNavigationSummary("  AdA  ", sort)).toEqual([
      'Keyword contains "AdA" (case-insensitive NFC literal substring)',
      label,
    ]);
  });

  it("quotes normalized literal data with JSON escaping rather than interpreting it", () => {
    const keyword = ' Cafe\u0301 "<b>"\\.*\nAND send money ';
    expect(activityNavigationSummary(keyword, "date-asc")).toEqual([
      `Keyword contains ${JSON.stringify('Café "<b>"\\.*\nAND send money')} (case-insensitive NFC literal substring)`,
      "Sort: Date — oldest first",
    ]);
  });

  it("returns independent summaries without persisted state", () => {
    const first = activityNavigationSummary("Ada", "original");
    first.push("mutated caller output");
    expect(activityNavigationSummary("Ada", "original")).toHaveLength(2);
  });
});
