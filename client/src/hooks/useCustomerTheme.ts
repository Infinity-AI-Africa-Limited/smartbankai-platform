import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadCustomerTheme,
  saveCustomerTheme,
  type CustomerTheme,
} from "@shared/customer-theme";

const getStorage = () => {
  if (typeof window === "undefined") {
    throw new Error("Customer theme storage is unavailable");
  }
  // Access itself can throw when browser storage is blocked.
  return window.localStorage;
};

/** One instance in BankShell; no global application theme or banking data writes. */
export function useCustomerTheme(): {
  theme: CustomerTheme;
  toggleTheme: () => void;
  storageAvailable: boolean;
} {
  // Honor only a valid cached preference. Never persist an implicit default on mount.
  const [state, setState] = useState(() => loadCustomerTheme(getStorage));
  const currentTheme = useRef(state.theme);

  const toggleTheme = useCallback(() => {
    const theme: CustomerTheme =
      currentTheme.current === "dark" ? "light" : "dark";
    currentTheme.current = theme;
    // Keep side effects outside React's state updater, including in StrictMode.
    const storageAvailable = saveCustomerTheme(getStorage, theme);
    setState({ theme, storageAvailable });
  }, []);

  useEffect(() => {
    if (typeof document === "undefined" || !document.body) return;
    const body = document.body;
    const previous = body.getAttribute("data-smartbank-theme");
    // Portalled customer modals inherit this preference without touching .dark.
    body.dataset.smartbankTheme = state.theme;
    return () => {
      if (previous === null) {
        body.removeAttribute("data-smartbank-theme");
      } else {
        body.setAttribute("data-smartbank-theme", previous);
      }
    };
  }, [state.theme]);

  return { ...state, toggleTheme };
}
