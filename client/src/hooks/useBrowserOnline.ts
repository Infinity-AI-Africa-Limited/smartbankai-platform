import { useEffect, useState } from "react";

/** Browser connectivity is a hint, never evidence that bank services are online. */
export function useBrowserOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const wentOnline = () => setOnline(true);
    const wentOffline = () => setOnline(false);

    window.addEventListener("online", wentOnline);
    window.addEventListener("offline", wentOffline);
    // Cover a connectivity change between the initial render and subscription.
    setOnline(
      typeof navigator === "undefined" ? true : navigator.onLine !== false
    );

    return () => {
      window.removeEventListener("online", wentOnline);
      window.removeEventListener("offline", wentOffline);
    };
  }, []);

  return online;
}
