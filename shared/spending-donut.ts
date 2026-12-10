import type { SampleSpendingSummary } from "./activity-summary";

export const DONUT_PATH_LENGTH = 1_000_000;
const PATH_LENGTH = BigInt(DONUT_PATH_LENGTH);

export type SpendingDonutSegment = {
  label: string;
  amountMinor: string;
  count: number;
  basisPoints: number;
  start: number;
  end: number;
};

function minorValue(value: string): bigint {
  if (typeof value !== "string" || !/^\d{1,100}$/.test(value)) {
    throw new RangeError("NGN minor units must be a non-negative digit string of at most 100 digits");
  }
  return BigInt(value);
}

/** Format an integer basis-point share without converting money or ratios through floating point. */
export function displayBasisPoints(basisPoints: number): string {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000) {
    throw new RangeError("Basis points must be an integer from 0 to 10,000");
  }
  const whole = Math.floor(basisPoints / 100);
  const fraction = String(basisPoints % 100).padStart(2, "0");
  return `${whole}.${fraction}%`;
}

/**
 * Build deterministic pathLength geometry from exact decimal strings. The only
 * Number values produced here are bounded coordinates in [0, DONUT_PATH_LENGTH].
 */
export function buildSpendingDonutGeometry(
  summary: Pick<SampleSpendingSummary, "totalMinor" | "groups">
): SpendingDonutSegment[] {
  const total = minorValue(summary.totalMinor);
  if (total === BigInt(0)) return [];

  const segments: SpendingDonutSegment[] = [];
  let cumulative = BigInt(0);
  for (const group of summary.groups) {
    const amount = minorValue(group.amountMinor);
    if (amount === BigInt(0)) continue;
    cumulative += amount;
    const start = segments.length === 0
      ? 0
      : segments[segments.length - 1].end;
    const end = cumulative >= total
      ? DONUT_PATH_LENGTH
      : Number((cumulative * PATH_LENGTH) / total);
    segments.push({
      label: group.label,
      amountMinor: group.amountMinor,
      count: group.count,
      basisPoints: group.basisPoints,
      start,
      end,
    });
  }
  return segments;
}

const CATEGORY_COLORS = [
  "#0f766e",
  "#475569",
  "#b45309",
  "#2563eb",
  "#be123c",
  "#6d28d9",
  "#15803d",
  "#c2410c",
] as const;

/** Stable, bounded palette selection; labels never become CSS color values. */
export function spendingCategoryColor(label: string): string {
  let hash = 2166136261;
  for (let index = 0; index < label.length; index += 1) {
    hash ^= label.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return CATEGORY_COLORS[(hash >>> 0) % CATEGORY_COLORS.length];
}
