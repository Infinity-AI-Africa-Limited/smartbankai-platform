import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DashboardActivitySkeleton,
  showDashboardActivitySkeleton,
} from "../../client/src/components/banking/DashboardActivitySkeleton";

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("../../client/src/hooks/useGuidanceMotion", () => ({
  useGuidanceMotion: () => motion,
}));
const loading = {
  home: true,
  hasData: false,
  pending: true,
  fetchStatus: "fetching",
  online: true,
  hasError: false,
};
beforeEach(() => {
  motion.reduced = false;
});

describe("dashboard transaction loading", () => {
  it("shows decorative rows only for an active cold home read", () => {
    expect(showDashboardActivitySkeleton(loading)).toBe(true);
  });
  it.each([
    { home: false },
    { hasData: true },
    { pending: false },
    { fetchStatus: "paused" },
    { fetchStatus: "idle" },
    { online: false },
    { hasError: true },
  ])("does not replace unavailable or already-loaded content: %j", change => {
    expect(showDashboardActivitySkeleton({ ...loading, ...change })).toBe(
      false
    );
  });
  it("has one named busy region, three hidden placeholders and no fake transactions/actions", () => {
    const html = renderToStaticMarkup(createElement(DashboardActivitySkeleton));
    expect(html).toContain('aria-label="Recent activity"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Loading recent activity…");
    expect(html.match(/class="sb-transaction-skeleton-row"/g)).toHaveLength(3);
    expect(html).not.toMatch(
      /<button|<a\b|tabindex=|role="button"|₦|NGN|Shoprite|Export/
    );
    // Workspace status is announced by its existing parent; avoid duplicate live regions.
    expect(html).not.toMatch(/role="status"|aria-live=/);
  });
  it("uses a static reduced-motion marker when the existing device/app preference reduces motion", () => {
    motion.reduced = true;
    const html = renderToStaticMarkup(createElement(DashboardActivitySkeleton));
    expect(html).toContain('data-motion="reduced"');
    expect(html).not.toContain('data-motion="full"');
  });
  it("keeps theme-aware decorative styles and bounds shimmer to 4.8 seconds", () => {
    const css = readFileSync("client/src/index.css", "utf8");
    const block = css.slice(
      css.indexOf("/* Cold dashboard transaction reads:")
    );
    expect(block).toContain("background: var(--sb-line)");
    expect(block).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(block).toContain('[data-motion="full"]');
    expect(block).toContain(
      "animation: sb-activity-shimmer 1.6s ease-in-out 3"
    );
    expect(block).not.toMatch(/infinite|transition: all|animation-delay/);
  });
});
