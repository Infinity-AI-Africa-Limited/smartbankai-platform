export type MotionPreference = "system" | "reduce";
export const MOTION_PREFERENCE_KEY = "smartbank-guidance-motion-v1";
type PreferenceStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function parseMotionPreference(value: unknown): MotionPreference {
  return value === "reduce" ? "reduce" : "system";
}
export function motionIsReduced(
  preference: MotionPreference,
  deviceReduces: boolean
): boolean {
  // A local preference may strengthen, never override, the device preference.
  return preference === "reduce" || deviceReduces;
}
export function loadMotionPreference(getStorage: () => PreferenceStorage): {
  preference: MotionPreference;
  storageAvailable: boolean;
} {
  try {
    return {
      preference: parseMotionPreference(
        getStorage().getItem(MOTION_PREFERENCE_KEY)
      ),
      storageAvailable: true,
    };
  } catch {
    return { preference: "system", storageAvailable: false };
  }
}
export function saveMotionPreference(
  getStorage: () => PreferenceStorage,
  preference: MotionPreference
): boolean {
  try {
    getStorage().setItem(
      MOTION_PREFERENCE_KEY,
      parseMotionPreference(preference)
    );
    return true;
  } catch {
    return false;
  }
}
