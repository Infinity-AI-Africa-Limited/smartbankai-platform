import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { serverClockOffset } from "../../shared/server-clock";
import { signingAvailability } from "../../shared/signing-guidance";
import { approvalCasesCsv } from "../../shared/activity-summary";
import { formatMoney } from "../../shared/banking";
import { LEGACY_USER_INFO_KEY } from "../../client/src/_core/hooks/useAuth";

// Signing deadlines are server timestamps judged on the device. Attempts last two
// minutes, so a phone whose clock ran two minutes fast could never sign.
describe("server clock offset", () => {
  it("is server time minus the device time the response arrived", () => {
    expect(serverClockOffset(1_000_000, 1_120_000)).toBe(-120_000);
    expect(serverClockOffset(1_120_000, 1_000_000)).toBe(120_000);
    expect(serverClockOffset(1_000_000, 1_000_000)).toBe(0);
  });

  it("falls back to no correction for missing or unusable samples", () => {
    for (const [serverNow, receivedAt] of [
      [undefined, 1_000_000],
      [1_000_000, 0],
      [Number.NaN, 1_000_000],
      [1_000_000, Number.POSITIVE_INFINITY],
      ["1000000", 1_000_000],
      [-5, 1_000_000],
    ] as const) {
      expect(serverClockOffset(serverNow, receivedAt)).toBe(0);
    }
  });
});

describe("signing under device clock skew", () => {
  const serverNow = 1_800_000_000_000;
  const input = {
    status: "awaiting_approval" as const,
    caseExpiresAt: serverNow + 600_000,
    attemptExpiresAt: serverNow + 90_000,
    attemptStatus: "pending" as const,
    activeMethod: "hardware-key" as const,
    selectedMethod: "hardware-key" as const,
    selectedAllowed: true,
    switchCount: 0,
    maxSwitches: 3,
    failureCount: 0,
    maxFailures: 3,
  };

  it("lets a customer sign whose device clock runs two minutes fast", () => {
    const deviceNow = serverNow + 120_000;
    const offset = serverClockOffset(serverNow, deviceNow);
    // The defect: read raw, the attempt with 90 seconds left looks expired.
    expect(signingAvailability(input, deviceNow).canAuthorise).toBe(false);
    // The fix: read against the server clock, it is open.
    expect(signingAvailability(input, deviceNow + offset).canAuthorise).toBe(true);
  });

  it("closes signing for a slow device once the server's deadline has passed", () => {
    const slow = 120_000;
    const trueServerTime = serverNow + 100_000; // ten seconds past the attempt deadline
    const deviceNow = trueServerTime - slow;
    // An earlier response: stamped by the server, received by the slow device.
    const offset = serverClockOffset(serverNow, serverNow - slow);
    // Read raw, the slow device would wrongly still offer signing.
    expect(signingAvailability(input, deviceNow).canAuthorise).toBe(true);
    // Read against the server clock, it has closed.
    expect(signingAvailability(input, deviceNow + offset).canAuthorise).toBe(false);
  });
});

describe("ReviewPanel reads deadlines against the server clock", () => {
  it("reads the device clock in exactly one place, the corrected server clock", () => {
    const source = readFileSync(
      resolve(process.cwd(), "client/src/components/banking/ReviewPanel.tsx"),
      "utf8"
    );
    const reads = source.match(/Date\.now\(\)/g) ?? [];
    expect(reads).toHaveLength(1);
    expect(source).toContain("const serverTime = () => Date.now() + clockOffset.current;");
    expect(source).toContain("useState(serverTime)");
  });
});

describe("approval case export", () => {
  it("states that no bank money moved, for every current mode", () => {
    for (const mode of ["sandbox", "disconnected"] as const) {
      const csv = approvalCasesCsv([
        {
          id: "00000000-0000-4000-8000-000000000001",
          mode,
          status: "review",
          createdAt: Date.UTC(2026, 11, 20),
          envelope: { beneficiaryName: "Ada Obi", amountMinor: "2500000" },
        } as never,
      ]);
      expect(csv).toContain('"No - disconnected preview"');
    }
  });
});

describe("signing review amounts", () => {
  // The float implementation this replaced, kept as the reference.
  const [standard, whole] = [2, 0].map(
    places =>
      new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        maximumFractionDigits: places,
        minimumFractionDigits: places,
      })
  );
  const intl = (minor: string, compact = false) =>
    (compact ? whole : standard).format(Number(minor) / 100);

  it("renders exactly what the float version rendered wherever that was exact", () => {
    const samples = ["0", "1", "49", "50", "99", "100", "149", "150", "50000000"];
    for (let kobo = 0; kobo < 2_000_000; kobo += 997) samples.push(String(kobo));
    for (let i = 0; i < 2_000; i++)
      samples.push(String(Math.floor(Math.random() * 1e14)));
    for (const minor of samples) {
      expect(formatMoney(minor)).toBe(intl(minor));
      expect(formatMoney(minor, true)).toBe(intl(minor, true));
      // Intl prints negative zero as "-₦0.00"; zero is unsigned here (tested below).
      if (minor !== "0") expect(formatMoney(`-${minor}`)).toBe(intl(`-${minor}`));
    }
  });

  it("stays exact past the point where a float drops kobo", () => {
    // 2^53 + 1 kobo: Number() cannot represent it.
    expect(formatMoney("9007199254740993")).toBe("₦90,071,992,547,409.93");
    expect(formatMoney("123456789012345678901234567890")).toBe(
      "₦1,234,567,890,123,456,789,012,345,678.90"
    );
  });

  it("never renders a malformed amount as money", () => {
    for (const bad of ["", "12.5", "1e3", "0x10", "₦100", "1,000", "NaN", "9".repeat(101)])
      expect(formatMoney(bad)).toBe("—");
    expect(formatMoney(undefined as never)).toBe("—");
  });

  it("drops the sign of an amount that rounds to zero", () => {
    expect(formatMoney("-0")).toBe("₦0.00");
    expect(formatMoney("-49", true)).toBe("₦0");
    expect(formatMoney("-50", true)).toBe("-₦1");
  });
});

describe("signed-in user details", () => {
  it("are never persisted to browser storage, and old copies are removed", () => {
    const source = readFileSync(
      resolve(process.cwd(), "client/src/_core/hooks/useAuth.ts"),
      "utf8"
    );
    expect(source).not.toMatch(/setItem\s*\(/);
    expect(source).not.toMatch(/sessionStorage|indexedDB|document\.cookie/);
    expect(source).toContain("localStorage.removeItem(LEGACY_USER_INFO_KEY)");
    expect(LEGACY_USER_INFO_KEY).toBe("manus-runtime-user-info");
  });
});
