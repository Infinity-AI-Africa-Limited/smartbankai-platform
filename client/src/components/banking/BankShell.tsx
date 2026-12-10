import type { ReactNode } from "react";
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
  const [location] = useLocation();
  const mobile = location.startsWith("/app");
  const prefix = mobile ? "/app" : "/banking";
  const { user, loading, logout } = useAuth();
  const queryClient = useQueryClient();
  const signOut = async () => {
    try {
      await logout();
    } finally {
      queryClient.removeQueries({ queryKey: getQueryKey(trpc.banking) });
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
    <div className={`sb ${mobile ? "sb-mobile-channel" : ""}`}>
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
          {user && (
            <nav className="sb-desktop-nav" aria-label="Banking navigation">
              {nav.map(n => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={location === n.href ? "active" : ""}
                  aria-current={location === n.href ? "page" : undefined}
                >
                  {n.label === "Ask SmartBank" && <Sparkles size={15} />}
                  {n.label}
                </Link>
              ))}
            </nav>
          )}
          <div className="sb-user">
            <span className="sb-session">
              <ShieldCheck size={14} /> You stay in control
            </span>
            {user && (
              <>
                <span className="sb-avatar" title={user.name ?? "Your profile"}>
                  {user.name?.charAt(0) ?? "U"}
                </span>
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
      {loading ? (
        <main id="banking-main" className="sb-content">
          <div className="sb-loading" role="status">
            Opening your banking experience…
          </div>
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
            {notice ?? "Loading bank connection status…"}
          </div>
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
                className={`${location === n.href ? "active" : ""} ${n.label === "Ask SmartBank" ? "sb-ask-nav" : ""}`}
                aria-current={location === n.href ? "page" : undefined}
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
