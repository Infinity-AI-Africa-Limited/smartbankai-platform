import { useEffect, useState } from "react";
import {
  loadMotionPreference,
  saveMotionPreference,
  parseMotionPreference,
  motionIsReduced,
  MOTION_PREFERENCE_KEY,
  type MotionPreference,
} from "@shared/motion-preference";

const getStorage = () => window.localStorage;
const deviceQuery = "(prefers-reduced-motion: reduce)";
const deviceReducesMotion = () =>
  typeof window === "undefined" ||
  typeof window.matchMedia !== "function" ||
  window.matchMedia(deviceQuery).matches;

/** Only presentation preference is persisted; no case state, timers or signing data. */
export function useGuidanceMotion() {
  const [stored] = useState(() => loadMotionPreference(getStorage));
  const [preference, setPreference] = useState<MotionPreference>(
    stored.preference
  );
  const [storageAvailable, setStorageAvailable] = useState(
    stored.storageAvailable
  );
  const [deviceReduces, setDeviceReduces] = useState(deviceReducesMotion);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(deviceQuery);
    const changed = () => setDeviceReduces(media.matches);
    changed();
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, []);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== MOTION_PREFERENCE_KEY && event.key !== null) return;
      setPreference(
        parseMotionPreference(event.key === null ? null : event.newValue)
      );
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  const choosePreference = (value: MotionPreference) => {
    setPreference(value);
    setStorageAvailable(saveMotionPreference(getStorage, value));
  };
  return {
    preference,
    choosePreference,
    reduced: motionIsReduced(preference, deviceReduces),
    deviceReduces,
    storageAvailable,
  };
}
