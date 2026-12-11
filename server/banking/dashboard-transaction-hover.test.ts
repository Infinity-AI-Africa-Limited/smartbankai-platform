import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("client/src/index.css", "utf8");
const block = css.slice(css.indexOf("/* Dashboard rows retain their existing details control;"));
const source = readFileSync("client/src/components/banking/Activity.tsx", "utf8");

describe("dashboard transaction hover presentation", () => {
  it("scopes feedback to compact activity, not full history or banking approval controls", () => {
    expect(source).toContain('compact ? " sb-activity-compact" : ""');
    expect(source).toContain('data-motion={compact ? (reduced ? "reduced" : "full") : undefined}');
    expect(block).not.toMatch(/\.sb-case-list|\.sb-review|\.sb-button|^\.sb-transaction-row\s*\{/m);
  });
  it("uses a decorative overlay and tiny icon transform without layout transitions", () => {
    expect(block).toContain("pointer-events: none");
    expect(block).toContain("var(--sb-mint) 6%");
    expect(block).toContain("transform: translateY(-1px)");
    expect(block).toContain("transition: opacity 140ms");
    expect(block).toContain("transition: transform 140ms");
    expect(block).not.toMatch(/transition: (?:all|padding|width|height|margin)|cursor: pointer|animation:/);
  });
  it("requires fine hover and both device/app permission for motion", () => {
    expect(block).toContain("@media (hover: hover) and (pointer: fine)");
    expect(block).toContain("@media (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)");
    expect(block).toContain('[data-motion="full"]');
    expect(source).toContain("const { reduced } = useGuidanceMotion()");
  });
  it("applies immediate keyboard treatment and preserves a visible details focus ring", () => {
    expect(block).toContain('.sb .sb-activity-compact[data-motion] .sb-transaction-row:focus-within::before { opacity: 1; transition: none; }');
    expect(block).toContain('.sb .sb-activity-compact[data-motion] .sb-transaction-row:focus-within > .sb-transaction-icon { transform: none; transition: none; }');
    expect(block).toContain("summary:focus-visible { outline: 2px solid var(--sb-mint)");
    expect(source).toContain('<div className="sb-transaction-row" key={a.id}>');
    expect(source).not.toMatch(/className="sb-transaction-row"[^>]*(?:onClick|tabIndex|role=)/);
  });
});
