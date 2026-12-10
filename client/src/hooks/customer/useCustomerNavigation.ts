import { useEffect, useRef } from "react";
import { customerRoute } from "@shared/customer-services";

export function useCustomerNavigation(
  location: string,
  authenticated: boolean
) {
  const route = customerRoute(location);
  const previous = useRef<string | null>(null);
  useEffect(() => {
    document.title = `${route.title} | SmartBank AI${route.prefix === "/app" ? " mobile-web preview" : ""}`;
    if (!authenticated) return;
    // Do not steal focus from the existing signing-step and expiry focus manager.
    if (route.view !== "review" && previous.current !== location) {
      const frame = requestAnimationFrame(() => {
        const target =
          (route.view === "assistant"
            ? document.querySelector<HTMLElement>(
                '.sb-composer textarea[aria-label="Ask SmartBank"]'
              )
            : null) ??
          document.querySelector<HTMLElement>("#banking-main h1") ??
          document.getElementById("banking-main");
        if (target) {
          if (target.tagName !== "TEXTAREA") target.tabIndex = -1;
          target.focus({ preventScroll: true });
        }
      });
      previous.current = location;
      return () => cancelAnimationFrame(frame);
    }
    previous.current = location;
  }, [location, authenticated, route.title, route.prefix, route.view]);
  return route;
}

export function useAskShortcut(enabled: boolean, launch: () => void) {
  useEffect(() => {
    if (!enabled) return;
    const listener = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k" &&
        !event.repeat
      ) {
        event.preventDefault();
        launch(); // Navigation/focus only. No intent or banking mutation.
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [enabled, launch]);
}
