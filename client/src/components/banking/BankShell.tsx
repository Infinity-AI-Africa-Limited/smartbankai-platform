import { useCallback, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowUpRight,
  CircleHelp,
  House,
  LogOut,
  ReceiptText,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { trpc } from "@/lib/trpc";
import { useBrowserOnline } from "@/hooks/useBrowserOnline";
import { ErrorNotice } from "./TaskCards";
import { useCustomerTheme } from "@/hooks/useCustomerTheme";
import { CustomerThemeToggle } from "./CustomerThemeToggle";
import { useAskShortcut } from "@/hooks/customer/useCustomerNavigation";
import { customerRoute } from "@shared/customer-services";

export function BankMark() {
  return (
    <span className="sb-mark" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}
export function BankShell({
  children,
  notice,
}: {
  children: ReactNode;
  notice?: string;
}) {
  const [location, navigate] = useLocation();
  const mobile = location.startsWith("/app");
  const prefix = mobile ? "/app" : "/banking";
  const { user, loading, error, refresh, logout } = useAuth();
  const online = useBrowserOnline();
  const { theme, toggleTheme } = useCustomerTheme();
  const queryClient = useQueryClient();
  const [workspaceClosed, setWorkspaceClosed] = useState(false);
  const launchAsk = useCallback(() => {
    navigate(`${prefix}/assistant`);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLTextAreaElement>(
          '.sb-composer textarea[aria-label="Ask SmartBank"]'
        )
        ?.focus()
    );
  }, [navigate, prefix]);
  useAskShortcut(!!user && !workspaceClosed, launchAsk);
  const route = customerRoute(location);
  const navLocation =
    route.view === "review"
      ? `${prefix}/transfer`
      : route.view === "statements"
        ? `${prefix}/transactions`
        : location.split("?")[0];
  const signOut = async () => {
    setWorkspaceClosed(true);
    queryClient.removeQueries({ queryKey: getQueryKey(trpc.banking) });
    queryClient.removeQueries({ queryKey: getQueryKey(trpc.servicing) });
    if (!online) return;
    try {
      await logout();
      // Never reopen banking content if the session-clearing read still finds a user.
      if (
        queryClient.getQueryData(
          getQueryKey(trpc.auth.me, undefined, "query")
        ) === null
      )
        setWorkspaceClosed(false);
    } catch {
      // Keep customer content closed; completion requires an explicit retry.
    } finally {
      queryClient.removeQueries({ queryKey: getQueryKey(trpc.banking) });
      queryClient.removeQueries({ queryKey: getQueryKey(trpc.servicing) });
    }
  };
  const nav = [
    {
      href: `${prefix}/${mobile ? "home" : "dashboard"}`,
      label: "Home",
      icon: House,
    },
    { href: `${prefix}/transactions`, label: "Activity", icon: ReceiptText },
    { href: `${prefix}/assistant`, label: "Ask SmartBank", icon: Sparkles },
    { href: `${prefix}/transfer`, label: "Transfer", icon: ArrowUpRight },
    { href: `${prefix}/help`, label: "Help", icon: CircleHelp },
  ];
  return (
    <div
      className={`sb ${mobile ? "sb-mobile-channel" : ""}`}
      data-theme={theme}
    >
      <a className="sb-skip" href="#banking-main">
        Skip to content
      </a>
      <header className="sb-header">
        <div className="sb-header-inner">
          <Link className="sb-brand" href={nav[0].href}>
            <BankMark />
            <span>
              SmartBank<span className="sb-ai">AI</span>
              <small>by Infinity AI</small>
            </span>
          </Link>
          {user && !workspaceClosed && (
            <nav className="sb-desktop-nav" aria-label="Banking navigation">
              {nav.map(n => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={navLocation === n.href ? "active" : ""}
                  aria-current={navLocation === n.href ? "page" : undefined}
                >
                  {n.label === "Ask SmartBank" && <Sparkles size={15} />}
                  {n.label}
                </Link>
              ))}
            </nav>
          )}
          <div className="sb-user" id="sb-customer-display-mode">
            <CustomerThemeToggle theme={theme} onToggle={toggleTheme} />
            <span className="sb-session">
              <ShieldCheck size={14} /> You stay in control
            </span>
            {user && !workspaceClosed && (
              <>
                <Link
                  className="sb-avatar"
                  href={`${prefix}/profile`}
                  aria-label="Your preview profile"
                  title={user.name ?? "Your profile"}
                >
                  {user.name?.charAt(0) ?? "U"}
                </Link>
                <button
                  className="sb-icon-button"
                  aria-label="Sign out"
                  onClick={() => signOut()}
                >
                  <LogOut size={17} />
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      {workspaceClosed ? (
        <main id="banking-main" className="sb-content sb-signin">
          <h1>Your workspace is closed on this screen</h1>
          <p>
            {!online
              ? "You're offline. Reconnect and finish signing out to clear your browser session. Signing out will not be submitted automatically."
              : "Finish signing out to clear your browser session. Banking content stays hidden until you finish."}
          </p>
          <button
            className="sb-button"
            disabled={!online || loading}
            onClick={() => {
              void signOut();
            }}
          >
            Finish signing out <LogOut size={16} />
          </button>
        </main>
      ) : loading && online ? (
        <main id="banking-main" className="sb-content">
          <div className="sb-loading" role="status">
            Opening your banking experience…
          </div>
        </main>
      ) : !user && (error || !online) ? (
        <main id="banking-main" className="sb-content sb-signin">
          <h1>
            {!online ? "You're offline" : "We couldn't check your session"}
          </h1>
          <ErrorNotice
            message={
              !online
                ? "Reconnect to the internet to open your secure workspace. No banking action is queued or automatically retried."
                : "Your session could not be verified. Refresh to check again; a connection problem does not mean you are signed out."
            }
            retry={
              online
                ? () => {
                    void refresh();
                  }
                : undefined
            }
          />
        </main>
      ) : !user ? (
        <main id="banking-main" className="sb-content sb-signin">
          <BankMark />
          <span className="sb-eyebrow">BANKING THAT STARTS WITH YOU</span>
          <h1>
            A simpler way
            <br />
            to bank.
          </h1>
          <p>
            Ask a question. Review the details.
            <br />
            Make the final decision.
          </p>
          <button
            className="sb-button"
            onClick={() => {
              window.location.href = getLoginUrl();
            }}
          >
            Sign in to SmartBank <ArrowUpRight size={18} />
          </button>
          <small>
            Preview authentication is provided by Manus.
            <br />
            Bank customer authentication is not connected.
          </small>
        </main>
      ) : (
        <>
          <div className="sb-notice">
            <span className="sb-dot" />
            {!online
              ? "Offline · loaded samples only. Live status is unverified; no payment is queued."
              : (notice ?? "Loading bank connection status…")}
          </div>
          <nav
            className="sb-services sb-service-bar"
            aria-label="Customer services and task launcher"
          >
            <Link href={`${prefix}/services`}>Services</Link>
            <Link href={`${prefix}/notifications`}>Inbox</Link>
            <Link href={`${prefix}/support`}>Support</Link>
            <button
              type="button"
              aria-keyshortcuts="Control+k Meta+k"
              onClick={launchAsk}
            >
              Open Ask <kbd>Ctrl / ⌘ K</kbd>
            </button>
            {mobile && <small>Mobile-web preview</small>}
          </nav>
          <main id="banking-main" className="sb-content">
            {children}
          </main>
          <footer className="sb-footer">
            <span>
              SmartBank AI <span>by Infinity AI</span>
            </span>
            <span>AI prepares. You approve. The bank confirms.</span>
            {["admin", "platform_owner", "tenant_admin", "analyst"].includes(
              user.role
            ) && (
              <Link href="/tenant/approval-cases">
                Bank operations <ArrowUpRight size={12} />
              </Link>
            )}
          </footer>
          <nav className="sb-bottom-nav" aria-label="Mobile banking navigation">
            {nav.map(n => (
              <Link
                key={n.href}
                href={n.href}
                className={`${navLocation === n.href ? "active" : ""} ${n.label === "Ask SmartBank" ? "sb-ask-nav" : ""}`}
                aria-current={navLocation === n.href ? "page" : undefined}
              >
                <n.icon size={21} />
                <span>{n.label === "Ask SmartBank" ? "Ask" : n.label}</span>
              </Link>
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
