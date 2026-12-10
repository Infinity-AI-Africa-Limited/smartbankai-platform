import React, { useEffect, useId, useRef, useState } from "react";
import {
  displayNgn,
  summarizeSampleSpending,
  type SampleActivity,
} from "@shared/activity-summary";
import {
  buildSpendingDonutGeometry,
  displayBasisPoints,
  DONUT_PATH_LENGTH,
  spendingCategoryColor,
  type SpendingDonutSegment,
} from "@shared/spending-donut";

export type SpendingDonutProps = {
  rows: readonly SampleActivity[];
  constraints?: string[];
};

/** Screen-oriented viewBox coordinates: CSS rotates the ring -90deg, so it starts at the top. */
export function spendingDonutSegmentAtPoint(
  segments: readonly SpendingDonutSegment[],
  x: number,
  y: number
): SpendingDonutSegment | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const dx = x - 50;
  const dy = y - 50;
  const radius = Math.hypot(dx, dy);
  // The existing ring has radius 40 and stroke-width 12. Ignore its hole and surroundings.
  if (radius < 34 || radius > 46) return null;
  const fullTurn = Math.PI * 2;
  const angle = (Math.atan2(dx, -dy) + fullTurn) % fullTurn;
  const position = (angle / fullTurn) * DONUT_PATH_LENGTH;
  return (
    segments.find(
      segment => position >= segment.start && position < segment.end
    ) ?? null
  );
}

/** Ordered, allowlisted row content and applied constraints define the interaction snapshot. */
export function spendingDonutSnapshotKey(
  rows: readonly SampleActivity[],
  constraints: readonly string[]
): string {
  return JSON.stringify([
    constraints,
    rows.map(({ id, name, category, date, direction, amountMinor, review }) => [
      id,
      name,
      category,
      date,
      direction,
      amountMinor,
      review,
    ]),
  ]);
}

/** Local UI state resets for changed results, but survives equivalent props and theme changes. */
export function SpendingDonut({ rows, constraints = [] }: SpendingDonutProps) {
  return (
    <SpendingDonutSnapshot
      key={spendingDonutSnapshotKey(rows, constraints)}
      rows={rows}
      constraints={constraints}
    />
  );
}

function SpendingDonutSnapshot({ rows, constraints = [] }: SpendingDonutProps) {
  const summary = summarizeSampleSpending(rows);
  const segments = buildSpendingDonutGeometry(summary);
  const instanceId = useId();
  const headingId = `${instanceId}-heading`;
  const tooltipId = `${instanceId}-tooltip`;
  const root = useRef<HTMLElement>(null);
  const pointerWithin = useRef(false);
  const hoveredCategory = useRef<string | null>(null);
  const focusedCategory = useRef<string | null>(null);
  const pointer = useRef<{
    label: string;
    wasOpen: boolean;
    type: string;
  } | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeCategory = useRef<string | null>(null);
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const activeSegment = segments.find(segment => segment.label === activeLabel);
  const hasDebits = BigInt(summary.totalMinor) > BigInt(0);
  const constraintText =
    constraints.length > 0
      ? ` Applied filters: ${constraints.join(", ")}.`
      : "";

  const cancelClose = () => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const activate = (label: string | null) => {
    cancelClose();
    activeCategory.current = label;
    setActiveLabel(label);
  };
  const hover = (label: string | null) => {
    // Escape/Enter dismissal must survive pointer moves within the same slice.
    if (hoveredCategory.current === label) return;
    hoveredCategory.current = label;
    if (label !== null) activate(label);
  };
  const segmentFromPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    if (size <= 0) return null;
    return spendingDonutSegmentAtPoint(
      segments,
      50 + ((event.clientX - rect.left - rect.width / 2) * 100) / size,
      50 + ((event.clientY - rect.top - rect.height / 2) * 100) / size
    );
  };

  useEffect(
    () => () => {
      if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    },
    []
  );

  useEffect(() => {
    if (activeLabel === null) return;
    const dismiss = () => {
      if (closeTimer.current !== null) clearTimeout(closeTimer.current);
      closeTimer.current = null;
      activeCategory.current = null;
      setActiveLabel(null);
    };
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [activeLabel]);

  return (
    <section
      ref={root}
      className="sb-donut-panel"
      aria-labelledby={headingId}
      data-testid="dashboard-donut"
      data-total-minor={summary.totalMinor}
      onPointerEnter={event => {
        if (event.pointerType === "mouse" || event.pointerType === "pen") {
          pointerWithin.current = true;
          cancelClose();
        }
      }}
      onPointerLeave={event => {
        if (event.pointerType === "touch") return;
        pointerWithin.current = false;
        hoveredCategory.current = null;
        cancelClose();
        // A small grace interval also permits crossing a gap to an overflowing tooltip.
        closeTimer.current = setTimeout(() => {
          closeTimer.current = null;
          if (
            !pointerWithin.current &&
            (focusedCategory.current === null ||
              focusedCategory.current !== activeCategory.current)
          ) {
            activeCategory.current = null;
            setActiveLabel(null);
          }
        }, 200);
      }}
      onBlurCapture={event => {
        focusedCategory.current = null;
        if (
          !pointerWithin.current &&
          !event.currentTarget.contains(event.relatedTarget as Node | null)
        )
          activate(null);
      }}
    >
      <div className="sb-donut-layout">
        <div className="sb-donut-graphic">
          <h2 id={headingId}>Spending by category</h2>
          {hasDebits ? (
            <div className="sb-donut-center-node">
              <span>Total sample spending</span>
              <strong>{displayNgn(summary.totalMinor)}</strong>
            </div>
          ) : (
            <p className="sb-donut-empty">
              No sample spending in these results.
              {summary.creditCount > 0 && (
                <>
                  {" "}
                  {summary.creditCount} credit
                  {summary.creditCount === 1 ? "" : "s"} excluded.
                </>
              )}
            </p>
          )}
          <svg
            className="sb-donut"
            viewBox="0 0 100 100"
            role="img"
            aria-hidden="true"
            focusable="false"
            pointerEvents="all"
            onPointerMove={event => {
              if (event.pointerType === "mouse" || event.pointerType === "pen")
                hover(segmentFromPointer(event)?.label ?? null);
            }}
            onPointerEnter={event => {
              if (event.pointerType === "mouse" || event.pointerType === "pen")
                hover(segmentFromPointer(event)?.label ?? null);
            }}
            onPointerLeave={() => {
              hoveredCategory.current = null;
            }}
            onPointerDown={event => {
              const segment = segmentFromPointer(event);
              pointer.current = segment
                ? {
                    label: segment.label,
                    wasOpen: activeCategory.current === segment.label,
                    type: event.pointerType,
                  }
                : null;
            }}
            onPointerUp={event => {
              const pressed = pointer.current;
              const segment = segmentFromPointer(event);
              if (
                pressed &&
                pressed.type !== "mouse" &&
                segment?.label === pressed.label
              )
                activate(pressed.wasOpen ? null : pressed.label);
              pointer.current = null;
            }}
            onPointerCancel={() => {
              pointer.current = null;
            }}
          >
            <circle
              className="sb-donut-track"
              cx="50"
              cy="50"
              r="40"
              pathLength={DONUT_PATH_LENGTH}
              pointerEvents="none"
            />
            {segments.map(segment => (
              <circle
                key={segment.label}
                className="sb-donut-slice"
                cx="50"
                cy="50"
                r="40"
                pathLength={DONUT_PATH_LENGTH}
                pointerEvents="none"
                stroke={spendingCategoryColor(segment.label)}
                strokeDasharray={`${segment.end - segment.start} ${DONUT_PATH_LENGTH - (segment.end - segment.start)}`}
                strokeDashoffset={-segment.start}
                data-category={segment.label}
                data-amount-minor={segment.amountMinor}
                data-start={segment.start}
                data-end={segment.end}
              />
            ))}
          </svg>
        </div>

        <div className="sb-donut-legend">
          <p className="sb-donut-disclosure">
            Filtered sample statement: debit principal only; credits are
            excluded from spending.{constraintText} This is not live account
            spending. Hover a slice or focus a category for exact amounts and
            rounded shares. Tap or press Enter to toggle; Escape dismisses.
          </p>
          {hasDebits ? (
            <table>
              <caption className="sb-sr-only">
                Exact sample spending by category
              </caption>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Share</th>
                </tr>
              </thead>
              <tbody>
                {segments.map(segment => (
                  <tr key={segment.label}>
                    <th scope="row">
                      <button
                        type="button"
                        className="sb-donut-category-button"
                        aria-expanded={activeLabel === segment.label}
                        aria-controls={
                          activeLabel === segment.label ? tooltipId : undefined
                        }
                        aria-describedby={
                          activeLabel === segment.label ? tooltipId : undefined
                        }
                        onPointerEnter={event => {
                          if (
                            event.pointerType === "mouse" ||
                            event.pointerType === "pen"
                          )
                            hover(segment.label);
                        }}
                        onPointerLeave={() => {
                          hoveredCategory.current = null;
                        }}
                        onFocus={() => {
                          focusedCategory.current = segment.label;
                          activate(segment.label);
                        }}
                        onPointerDown={event => {
                          pointer.current = {
                            label: segment.label,
                            wasOpen: activeCategory.current === segment.label,
                            type: event.pointerType,
                          };
                        }}
                        onPointerCancel={() => {
                          pointer.current = null;
                        }}
                        onClick={event => {
                          const pressed = pointer.current;
                          if (event.detail === 0)
                            activate(
                              activeCategory.current === segment.label
                                ? null
                                : segment.label
                            );
                          else if (pressed && pressed.type !== "mouse")
                            activate(pressed.wasOpen ? null : segment.label);
                          else activate(segment.label);
                          pointer.current = null;
                        }}
                      >
                        <span
                          className="sb-donut-swatch"
                          aria-hidden="true"
                          style={{
                            backgroundColor: spendingCategoryColor(
                              segment.label
                            ),
                          }}
                        />
                        {segment.label}
                      </button>
                    </th>
                    <td>{displayNgn(segment.amountMinor)}</td>
                    <td>{displayBasisPoints(segment.basisPoints)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="sb-donut-counts">
              {summary.creditCount} credit{summary.creditCount === 1 ? "" : "s"}{" "}
              excluded from the debit total.
            </p>
          )}
          {activeSegment && (
            <div id={tooltipId} className="sb-donut-tooltip" role="tooltip">
              <strong>{activeSegment.label}</strong>
              <p>{displayNgn(activeSegment.amountMinor)}</p>
              <p>
                {displayBasisPoints(activeSegment.basisPoints)} share of
                filtered sample debit spending.
              </p>
              <small>
                Money is exact NGN principal, excluding fees. Shares are rounded
                down to two decimal places and may not sum to 100%. This is not
                live account spending.
              </small>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
