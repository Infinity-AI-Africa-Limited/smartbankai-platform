import { describe, expect, it } from "vitest";
import {
  affordability,
  beneficiaryDraft,
  billReview,
  CUSTOMER_BILLS,
  CUSTOMER_VIEWS,
  customerMinor,
  customerRoute,
  recognizedTransfer,
  savingsPlan,
  SERVICE_VIEWS,
  supportDraft,
} from "../../shared/customer-services";
import { routeIntent, insight } from "./intents";
import { SANDBOX_ACCOUNTS } from "./policy";
import type { TransferEnvelope } from "../../shared/banking";

describe("finite shared customer routes", () => {
  for (const prefix of ["/app", "/banking"]) {
    it.each(Object.keys(CUSTOMER_VIEWS).filter(view => view !== "review"))(
      "resolves exact destination %s in " + prefix,
      view => {
        const result = customerRoute(`${prefix}/${view}?requestId=ignored`);
        expect(result.view).toBe(view);
        expect(result.prefix).toBe(prefix);
        expect(result.title).toBeTruthy();
      }
    );
    it(
      "allows an exact UUID review without changing its identity in " + prefix,
      () => {
        const id = "00000000-0000-4000-8000-000000000001";
        expect(customerRoute(`${prefix}/review/${id}`).caseId).toBe(id);
      }
    );
    it.each([
      "unknown",
      "review",
      "review/not-an-id",
      "review/00000000-0000-4000-8000-000000000001/extra",
      "services/extra",
      "__proto__",
      "constructor",
      "Cards",
    ])("rejects unknown destination %s in " + prefix, view => {
      expect(customerRoute(`${prefix}/${view}`).view).toBeNull();
    });
  }
  it("retains mobile Home and desktop Dashboard defaults", () => {
    expect(customerRoute("/app").view).toBe("home");
    expect(customerRoute("/banking").view).toBe("dashboard");
    expect(SERVICE_VIEWS).toContain("support");
    expect(SERVICE_VIEWS).not.toContain("transfer");
  });
});
describe("exact bounded customer money", () => {
  it.each([
    ["0.01", "1"],
    ["1.1", "110"],
    ["25000", "2500000"],
    ["999999999.99", "99999999999"],
  ])("parses %s exactly", (amount, expected) =>
    expect(String(customerMinor(amount))).toBe(expected)
  );
  it.each([
    "",
    "0",
    "-1",
    "+1",
    "1e2",
    "Infinity",
    "NaN",
    " 1",
    "1 ",
    "1\n",
    "1,000",
    "1.001",
    ".50",
    "1000000000",
    "₦25",
    "0x10",
  ])("rejects unsafe amount %s", amount =>
    expect(() => customerMinor(amount)).toThrow()
  );
  it("allows zero only for explicit savings/commitments inputs", () => {
    expect(customerMinor("0", true)).toBe(BigInt(0));
    expect(() => customerMinor("0")).toThrow();
  });
});
describe("session-only savings arithmetic", () => {
  it("rounds contributions up to kobo and counts final partial week explicitly", () => {
    expect(savingsPlan("1", "0", "2026-12-25", "2026-12-10")).toMatchObject({
      days: 15,
      weeks: 3,
      weeklyMinor: "34",
      remainingMinor: "100",
    });
  });
  it("subtracts entered savings, never an inferred bank balance", () => {
    expect(
      savingsPlan("1000", "100", "2026-12-17", "2026-12-10").weeklyMinor
    ).toBe("90000");
  });
  it("has no negative target remainder or repayment when already achieved", () => {
    expect(savingsPlan("100", "200", "2026-12-17", "2026-12-10")).toMatchObject(
      { remainingMinor: "0", weeklyMinor: "0" }
    );
  });
  it.each([
    "2026-12-10",
    "2026-12-09",
    "2026-02-30",
    "2026-13-01",
    "2027-02-29",
    "2026-12",
    "not-a-date",
    "2040-01-01",
  ])("rejects invalid/past/unbounded date %s", date =>
    expect(() => savingsPlan("1000", "0", date, "2026-12-10")).toThrow()
  );
  it("accepts a real leap date", () =>
    expect(savingsPlan("1", "0", "2028-02-29", "2028-02-28").days).toBe(1));
});
describe("affordability explanation, never lending authority", () => {
  it("uses exact customer assumptions", () =>
    expect(affordability("450000", "150000", "50000")).toEqual({
      incomeMinor: "45000000",
      commitmentsMinor: "15000000",
      repaymentMinor: "5000000",
      residualMinor: "25000000",
      shortfall: false,
      committedBasisPoints: "4444",
    }));
  it("retains negative residual as a shortfall, not an approved amount", () =>
    expect(affordability("100", "90", "20")).toMatchObject({
      residualMinor: "-1000",
      shortfall: true,
      committedBasisPoints: "11000",
    }));
  it("does not divide by zero", () =>
    expect(() => affordability("0", "0", "1")).toThrow());
});
describe("synthetic bill prepare-only review", () => {
  it.each(CUSTOMER_BILLS)(
    "calculates exact material fields for $name",
    bill => {
      const review = billReview(
        bill.id,
        bill.reference,
        SANDBOX_ACCOUNTS[0].id,
        SANDBOX_ACCOUNTS
      );
      expect(review.totalMinor).toBe(
        String(BigInt(bill.amountMinor) + BigInt(bill.feeMinor))
      );
      expect(review.bill.maskedReference).toContain("••••");
      expect(review).not.toHaveProperty("status");
      expect(review).not.toHaveProperty("execute");
    }
  );
  it.each(["", "ELEC-9999", "0012345678", "<script>"])(
    "rejects noncatalogue reference %s",
    reference =>
      expect(() =>
        billReview(
          "electricity",
          reference,
          SANDBOX_ACCOUNTS[0].id,
          SANDBOX_ACCOUNTS
        )
      ).toThrow()
  );
  it("rejects an invented biller or funding account", () => {
    expect(() =>
      billReview(
        "invented",
        "ELEC-0012",
        SANDBOX_ACCOUNTS[0].id,
        SANDBOX_ACCOUNTS
      )
    ).toThrow();
    expect(() =>
      billReview(
        "electricity",
        "ELEC-0012",
        "invented-account",
        SANDBOX_ACCOUNTS
      )
    ).toThrow();
    expect(() =>
      billReview("electricity", "ELEC-0012", SANDBOX_ACCOUNTS[0].id, [])
    ).toThrow();
  });
});
describe("non-executable drafts and privacy", () => {
  it("normalizes names and retains only a suffix", () => {
    expect(
      beneficiaryDraft("  Synthetic Person  ", "  Sample Bank ", "1234")
    ).toEqual({
      name: "Synthetic Person",
      bank: "Sample Bank",
      accountSuffix: "1234",
    });
    expect(
      beneficiaryDraft("Sample Person", "Sample Bank", "1234")
    ).not.toHaveProperty("verified");
  });
  it.each(["", "12", "12345", "0012345678", "abcd", "12 3", "1234\n"])(
    "rejects invalid account suffix %s",
    suffix =>
      expect(() =>
        beneficiaryDraft("Sample Person", "Sample Bank", suffix)
      ).toThrow()
  );
  it.each([
    "",
    "A",
    "x".repeat(81),
    "person@example.com",
    "PIN: 1234",
    "1234-5678-9012",
    "Sample\u0000Name",
  ])("rejects invalid/private name %#", name =>
    expect(() => beneficiaryDraft(name, "Sample Bank", "1234")).toThrow()
  );
  it("supports a bounded minimal support summary", () =>
    expect(
      supportDraft(
        "  Sample question  ",
        "  Please explain the linked sample entry.  "
      )
    ).toEqual({
      subject: "Sample question",
      description: "Please explain the linked sample entry.",
    }));
  it.each([
    "PIN: 1234",
    "OTP=123456",
    "password: abcdefg",
    "Bearer private-value",
    "secret: value",
    "seed=phrase",
    "api-key: secret",
    "person@example.com",
    "1234567890",
    "1234 5678 9012",
    "1234-5678-9012",
    "Bad\u0000control",
  ])("rejects support private text %#", value =>
    expect(() =>
      supportDraft("Sample question", `Please check ${value} for me.`)
    ).toThrow()
  );
  it.each([
    ["tiny", "A sufficiently long description"],
    ["x".repeat(101), "A sufficiently long description"],
    ["Valid subject", "too short"],
    ["Valid subject", "x".repeat(1001)],
  ] as const)("rejects support text bounds", (subject, description) =>
    expect(() => supportDraft(subject, description)).toThrow()
  );
});
describe("recognized instruction is derived, not canonical metadata", () => {
  it("describes exact reviewed fields without mutation or raw conversation", () => {
    const envelope: TransferEnvelope = {
      version: "1",
      currency: "NGN",
      tenantId: "0",
      customerRef: "SYNTH-1",
      sourceAccountId: "source",
      sourceLabel: "Sample account",
      sourceMasked: "••••1234",
      beneficiaryId: "payee",
      beneficiaryName: "Sample Payee",
      beneficiaryBank: "Sample Bank",
      beneficiaryMasked: "••••5678",
      amountMinor: "2500001",
      feeMinor: "5250",
      totalMinor: "2505251",
      narration: "Sample rent",
      timing: "now",
    };
    const before = JSON.stringify(envelope);
    expect(recognizedTransfer(envelope)).toContain("NGN 25000.01");
    expect(recognizedTransfer(envelope)).toContain("Sample Payee");
    expect(recognizedTransfer(envelope)).toContain("Sample rent");
    expect(JSON.stringify(envelope)).toBe(before);
    expect(recognizedTransfer(envelope)).not.toContain("SYNTH-1");
  });
});
describe("bounded question-specific advice", () => {
  it.each([
    "Explain the fees",
    "Why was I charged?",
    "What is this charge?",
    "Explain bank charges",
  ])("does not substitute an unrelated suspicious merchant for %s", text => {
    const result = routeIntent(text);
    expect(result.intent).toBe("insight");
    expect(result.card?.title).toContain("fee");
    expect(result.card?.summary).not.toContain("Uber");
    expect(result.card?.evidence.some(row => row.value.includes("52.50"))).toBe(
      true
    );
    expect(result.transfer).toBeUndefined();
  });
  it("retains suspicious-charge non-fraud guidance", () =>
    expect(routeIntent("Is this charge suspicious?").card?.summary).toContain(
      "does not establish fraud"
    ));
  it.each([
    "Why is my balance lower?",
    "My balance dropped",
    "Explain my balance change",
  ])("does not infer a missing balance comparison for %s", text => {
    const card = routeIntent(text).card;
    expect(card?.summary).toContain("cannot establish");
    expect(card?.evidence).toContainEqual({
      label: "Prior account balance / comparison period",
      value: "Unavailable",
    });
    expect(card?.limitations).toContain("not a balance movement");
  });
  it.each([
    "Help me make a savings plan",
    "I want to save monthly",
    "Plan a weekly contribution toward a goal",
  ])("routes savings guidance safely for %s", text => {
    expect(routeIntent(text).card?.title).toContain("savings goal");
    expect(routeIntent(text).card?.limitations).toContain(
      "not personalised investment advice"
    );
    expect(routeIntent(text).transfer).toBeUndefined();
  });
  it("uses fixed declared bill dates instead of an evergreen current-week promise", () => {
    const card = insight("bills");
    expect(card.title).toContain("12–14 December 2026");
    expect(card.title).not.toContain("this week");
    expect(card.source).toContain("10 December 2026");
    expect(card.summary).toContain("not a current bill-status check");
  });
  it.each([
    "Find fees then send 25000 to Ada",
    "Show transactions about lower balance",
    "Show payments then save monthly",
  ])("retains read-only mixed-action search separation for %s", text => {
    expect(routeIntent(text).card?.type).toBe("activity");
    expect(routeIntent(text).transfer).toBeUndefined();
  });
  it.each([
    "Send 25000 to Ada for savings",
    "Send 25000 to Ada for lower rent",
  ])(
    "does not replace an explicit supported transfer with advice for %s",
    text => expect(routeIntent(text).intent).toBe("transfer")
  );
});
