import { describe, expect, it } from "vitest";
import { parseTransferAmount, routeIntent } from "./intents";

// The transfer parser only pre-fills a form the customer reviews and signs, so
// no amount here can move money unreviewed. A confident wrong pre-fill still
// invites approval by habit, and money must never pass through floating point.
describe("transfer amount parsing", () => {
  it("scales shorthand exactly rather than through floating point", () => {
    // Number("2.05") * 1e6 is 2049999.9999999998; ~2.9% of two-decimal amounts broke.
    expect(parseTransferAmount("Send 2.05m to Ada")).toBe("2050000");
    expect(parseTransferAmount("Send 2.01k to Ada")).toBe("2010");
    expect(parseTransferAmount("Send 4.03k to Ada")).toBe("4030");
    expect(parseTransferAmount("Send 0.07m to Ada")).toBe("70000");
  });

  it("scales every two-decimal amount exactly for every multiplier", () => {
    const exact = (s: string, zeros: number) => {
      const [w, f = ""] = s.split(".");
      return (w + f.padEnd(zeros, "0")).replace(/^0+(?=\d)/, "");
    };
    const wrong: string[] = [];
    for (let c = 1; c <= 100_000; c++) {
      const s = (c / 100).toFixed(2).replace(/\.?0+$/, "");
      for (const [suffix, zeros] of [["k", 3], ["m", 6], [" thousand", 3], [" million", 6]] as const) {
        const got = parseTransferAmount(`Send ${s}${suffix} to Ada`);
        if (got !== exact(s, zeros) && wrong.length < 5) wrong.push(`${s}${suffix} -> ${got}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("never reads a ten-digit account number as the amount", () => {
    // Previously pre-filled ₦123,456,789, which fits the form's 10-digit limit.
    expect(parseTransferAmount("Pay Ada 0123456789 ₦5,000")).toBe("5000");
    expect(parseTransferAmount("Send to account 0123456789 the sum of 5000")).toBe("5000");
    expect(parseTransferAmount("Send 07031234567 to Ada")).toBe("");
  });

  it("prefers a currency-marked figure over a bare one", () => {
    expect(parseTransferAmount("Send 2 people ₦5,000")).toBe("5000");
    expect(parseTransferAmount("Send 5000 naira to Ada")).toBe("5000");
    expect(parseTransferAmount("Send ₦1,500.50 to Ada")).toBe("1500.50");
  });

  it("understands thousand and million", () => {
    expect(parseTransferAmount("Send Ada 2 thousand naira")).toBe("2000");
    expect(parseTransferAmount("Send 1.5 million to Ada")).toBe("1500000");
  });

  it("leaves the amount empty rather than half-reading an ambiguous figure", () => {
    // "1.234k" used to become "1".
    expect(parseTransferAmount("Send 1.234k to Ada")).toBe("");
    expect(parseTransferAmount("Send money to Ada")).toBe("");
  });
});

describe("transfer recipient parsing", () => {
  it("drops trailing courtesy words", () => {
    // "Ada now please" used to keep "Ada now", which matched no beneficiary.
    const r = routeIntent("Send ₦5,000 to Ada now please");
    expect(r.transfer?.beneficiaryQuery).toBe("Ada");
    expect(r.transfer?.candidates.length).toBeGreaterThan(0);
  });

  it("drops a figure stated after the name", () => {
    const r = routeIntent("Send to Ada ₦5,000");
    expect(r.transfer?.beneficiaryQuery).toBe("Ada");
    expect(r.transfer?.amount).toBe("5000");
  });

  it("still refuses to guess between beneficiaries", () => {
    const r = routeIntent("Send 2.05m to Ada");
    expect(r.advisoryOnly).toBe(true);
    expect(r.transfer?.candidates.length).toBeGreaterThan(1);
    expect(r.message).toContain("Which beneficiary");
  });
});
