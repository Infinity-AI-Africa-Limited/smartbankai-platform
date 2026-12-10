export type CustomerTheme = "light" | "dark";

export const CUSTOMER_THEME_KEY = "smartbank-customer-theme-v1";

type ThemeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

/** Stored values are exact, bounded presentation preferences, never account data. */
export function parseCustomerTheme(value: unknown): CustomerTheme {
  return value === "light" ? "light" : "dark";
}

export function loadCustomerTheme(getStorage: () => ThemeStorage): {
  theme: CustomerTheme;
  storageAvailable: boolean;
} {
  try {
    return {
      theme: parseCustomerTheme(getStorage().getItem(CUSTOMER_THEME_KEY)),
      storageAvailable: true,
    };
  } catch {
    return { theme: "dark", storageAvailable: false };
  }
}

export function saveCustomerTheme(
  getStorage: () => ThemeStorage,
  theme: CustomerTheme
): boolean {
  // Do not turn an unexpected runtime value into a persisted preference.
  if (theme !== "light" && theme !== "dark") return false;
  try {
    getStorage().setItem(CUSTOMER_THEME_KEY, theme);
    return true;
  } catch {
    return false;
  }
}
