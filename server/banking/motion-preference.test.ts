import { describe, expect, it } from "vitest";
import {
  loadMotionPreference,
  saveMotionPreference,
  motionIsReduced,
  parseMotionPreference,
  MOTION_PREFERENCE_KEY,
} from "../../shared/motion-preference";

describe("guidance motion preference", () => {
  it.each([
    ["system", false, false],
    ["system", true, true],
    ["reduce", false, true],
    ["reduce", true, true],
  ] as const)(
    "%s with device reduce=%s gives reduce=%s",
    (preference, device, expected) => {
      expect(motionIsReduced(preference, device)).toBe(expected);
    }
  );
  it.each([null, undefined, "", "animate", "off", "SYSTEM", { reduce: true }])(
    "rejects unknown stored preference %j",
    value => {
      expect(parseMotionPreference(value)).toBe("system");
    }
  );
  it("round-trips only the nonsensitive UI preference", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    expect(loadMotionPreference(() => storage)).toEqual({
      preference: "system",
      storageAvailable: true,
    });
    expect(saveMotionPreference(() => storage, "reduce")).toBe(true);
    expect(loadMotionPreference(() => storage)).toEqual({
      preference: "reduce",
      storageAvailable: true,
    });
    expect([...values.entries()]).toEqual([[MOTION_PREFERENCE_KEY, "reduce"]]);
    expect(saveMotionPreference(() => storage, "system")).toBe(true);
    expect(loadMotionPreference(() => storage).preference).toBe("system");
  });
  it("handles blocked storage access", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    expect(loadMotionPreference(blocked)).toEqual({
      preference: "system",
      storageAvailable: false,
    });
    expect(saveMotionPreference(blocked, "reduce")).toBe(false);
  });
  it("handles read and quota failures without persisting other state", () => {
    const storage = {
      getItem: () => {
        throw new Error("read blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(loadMotionPreference(() => storage).storageAvailable).toBe(false);
    expect(saveMotionPreference(() => storage, "reduce")).toBe(false);
  });
});
