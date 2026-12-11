import { useGuidanceMotion } from "@/hooks/useGuidanceMotion";

/** A cold read only: never replace cached rows or an offline/error state. */
export function showDashboardActivitySkeleton(state: {
  home: boolean;
  hasData: boolean;
  pending: boolean;
  fetchStatus: string;
  online: boolean;
  hasError: boolean;
}) {
  return (
    state.home &&
    !state.hasData &&
    state.pending &&
    state.fetchStatus === "fetching" &&
    state.online &&
    !state.hasError
  );
}

/** Decorative shapes only; no fabricated merchant, balance or export controls. */
export function DashboardActivitySkeleton() {
  const { reduced } = useGuidanceMotion();
  return (
    <section
      className="sb-panel sb-activity sb-activity-loading"
      aria-label="Recent activity"
      aria-busy="true"
      data-motion={reduced ? "reduced" : "full"}
    >
      <div className="sb-section-head">
        <div>
          <span className="sb-eyebrow">A QUICK LOOK</span>
          <h2>Recent activity</h2>
        </div>
      </div>
      <p className="sb-activity-loading-note">Loading recent activity…</p>
      <div className="sb-transaction-skeletons" aria-hidden="true">
        {[0, 1, 2].map(index => (
          <div className="sb-transaction-skeleton-row" key={index}>
            <span className="sb-skeleton-shape sb-skeleton-icon" />
            <span className="sb-skeleton-copy">
              <span className="sb-skeleton-shape sb-skeleton-name" />
              <span className="sb-skeleton-shape sb-skeleton-meta" />
            </span>
            <span className="sb-skeleton-shape sb-skeleton-amount" />
          </div>
        ))}
      </div>
    </section>
  );
}
