import React, { useId } from "react";
import { Link } from "wouter";
import { CircleHelp, Landmark, Sparkles, WifiOff } from "lucide-react";

export type ConnectionNoticeProps = {
  integration?: {
    accounts: boolean;
    coreBanking: boolean;
    mlAdvice: boolean;
  };
  mode?: "sandbox" | "disconnected";
  online: boolean;
  prefix: string;
};

/** Configuration and browser connectivity are separate from live bank health. */
export function ConnectionNotice({
  integration,
  mode,
  online,
  prefix,
}: ConnectionNoticeProps) {
  const titleId = useId();
  const bankUnavailable =
    mode === "disconnected" ||
    integration?.accounts === false ||
    integration?.coreBanking === false;
  const bankConfigured =
    !bankUnavailable &&
    integration?.accounts === true &&
    integration.coreBanking;
  const mlUnavailable = integration?.mlAdvice === false;
  const mlConfigured = integration?.mlAdvice === true;
  const title = !online
    ? "You're offline"
    : bankUnavailable && mlUnavailable
      ? "Live bank and ML services are unavailable"
      : bankUnavailable || mlUnavailable
        ? "Some live services are unavailable"
        : "Live service status is not verified";
  // Only existing customer help routes are permitted, including before bootstrap.
  const helpPrefix =
    prefix.replace(/\/+$/, "") === "/app" ? "/app" : "/banking";

  return (
    <section
      className={`sb-connection-notice${!online ? " is-offline" : ""}`}
      aria-labelledby={titleId}
    >
      <div
        className="sb-connection-head"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {!online && <WifiOff size={20} aria-hidden="true" />}
        <div>
          <h2 id={titleId}>{title}</h2>
          <p>
            {!online
              ? "Samples already loaded remain browsable. They are demonstrations, not live bank data or live ML advice."
              : mode === "sandbox"
                ? "Sample accounts and explanations only. No real money moves."
                : "Samples, if shown, are demonstrations, not live bank data or live ML advice."}
          </p>
        </div>
      </div>
      <details className="sb-connection-details">
        <summary>Connection details & safety</summary>
        <div className="sb-connection-grid">
          <article className="sb-connection-card">
            <Landmark size={20} aria-hidden="true" />
            <div>
              <h3>Live bank connection</h3>
              <p>
                {bankUnavailable
                  ? "Live accounts and payments are unavailable because the bank integration is not configured."
                  : bankConfigured
                    ? "The bank integration is configured, but live availability is not verified."
                    : "The bank integration status is not verified. Live accounts and payments are not confirmed available."}
                {!online &&
                  " Your browser is offline, so it cannot check current bank status."}
              </p>
            </div>
          </article>
          <article className="sb-connection-card">
            <Sparkles size={20} aria-hidden="true" />
            <div>
              <h3>Live ML advice</h3>
              <p>
                {mlUnavailable
                  ? "Live ML advice is unavailable because the ML integration is not configured. Sample explanations are not live ML advice."
                  : mlConfigured
                    ? "The ML advice integration is configured, but live availability is not verified. Any advice is advisory only."
                    : "The ML advice integration status is not verified. Sample explanations are not live ML advice."}
                {!online &&
                  " Your browser is offline, so it cannot check current advice status."}
              </p>
            </div>
          </article>
        </div>
        <p className="sb-connection-safety">
          {!online &&
            "Reconnect to the internet, then refresh read-only status. "}
          Being online does not confirm a bank connection. No payments are
          queued or automatically retried. Refreshing checks read-only status;
          it does not reconnect a bank or resend a payment.
        </p>
        <Link className="sb-connection-help" href={`${helpPrefix}/help`}>
          <CircleHelp size={16} aria-hidden="true" /> Read how SmartBank works
        </Link>
      </details>
    </section>
  );
}
