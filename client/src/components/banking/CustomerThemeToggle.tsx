import React from "react";
import { Moon, Sun } from "lucide-react";
import type { CustomerTheme } from "@shared/customer-theme";

export interface CustomerThemeToggleProps {
  theme: CustomerTheme;
  onToggle: () => void;
}

export function CustomerThemeToggle({
  theme,
  onToggle,
}: CustomerThemeToggleProps) {
  const dark = theme === "dark";
  const Icon = dark ? Moon : Sun;
  return (
    <button
      type="button"
      className="sb-theme-toggle"
      role="switch"
      aria-label="Dark mode"
      aria-checked={dark}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={onToggle}
    >
      <Icon size={16} aria-hidden="true" focusable="false" />
      <span>{dark ? "Dark" : "Light"}</span>
    </button>
  );
}
