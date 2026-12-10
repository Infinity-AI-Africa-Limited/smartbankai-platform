import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Bell,
  Menu,
  X,
  LogOut,
  LayoutDashboard,
  Building2,
  Bot,
  Activity,
  Users,
  CreditCard,
  FileText,
  Settings,
  ClipboardList,
  ShieldCheck,
} from "lucide-react";
import { OwnerGate, linkClass, useOwnerTenant } from "./owner/OwnerUI";
import { scopedHref } from "./owner/model";

const navigation = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Tenants", href: "/tenants", icon: Building2 },
  { label: "Agent control center", href: "/agents", icon: Bot },
  { label: "Monitoring coverage", href: "/monitoring", icon: Activity },
  { label: "Users & membership", href: "/users", icon: Users },
  { label: "Prototype invoices", href: "/billing", icon: CreditCard },
  {
    label: "Approval-case evidence",
    href: "/tenant/approval-cases",
    icon: ShieldCheck,
  },
  {
    label: "Servicing workspace",
    href: "/tenant/workspace",
    icon: ClipboardList,
  },
  { label: "Audit & reports", href: "/audit", icon: FileText },
  { label: "Settings & readiness", href: "/settings", icon: Settings },
  { label: "My inbox", href: "/notifications", icon: Bell },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <OwnerGate>
      <OwnerLayout>{children}</OwnerLayout>
    </OwnerGate>
  );
}
function OwnerLayout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [location] = useLocation();
  const tenantId = useOwnerTenant();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const inbox = trpc.servicing.notifications.list.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: true,
  });
  const sidebar = (
    <>
      <div className="p-5 border-b border-slate-700">
        <Link href="/dashboard" className="font-bold text-lg text-white">
          SmartBank AI
        </Link>
        <p className="text-xs text-slate-400 mt-1">
          Infinity AI · owner administration
        </p>
      </div>
      <nav
        aria-label="Owner navigation"
        className="flex-1 overflow-auto p-3 space-y-1"
      >
        {navigation.map(item => (
          <Link
            key={item.href}
            href={scopedHref(item.href, tenantId)}
            onClick={() => setMobileOpen(false)}
            aria-current={location === item.href ? "page" : undefined}
            className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm ${location === item.href ? "bg-blue-500/20 text-blue-200" : "text-slate-300 hover:bg-slate-800"}`}
          >
            <item.icon aria-hidden="true" className="h-4 w-4 shrink-0" />
            {item.label}
          </Link>
        ))}
        <div className="border-t border-slate-700 mt-3 pt-3 text-sm space-y-2">
          <Link
            className="block text-slate-300 px-3 py-2"
            href={scopedHref("/tenant/overview", tenantId)}
          >
            Tenant portal
          </Link>
          <Link className="block text-slate-300 px-3 py-2" href="/banking/home">
            Customer web prototype
          </Link>
          <Link className="block text-slate-300 px-3 py-2" href="/app/home">
            Customer mobile prototype
          </Link>
        </div>
      </nav>
      <div className="p-4 border-t border-slate-700 text-sm">
        <p className="text-white break-words">{user?.name ?? "Owner"}</p>
        <p className="text-amber-200 text-xs">Active platform owner</p>
        <Button
          variant="ghost"
          disabled={signingOut}
          onClick={async () => {
            setSigningOut(true);
            setLogoutError(false);
            try {
              await logout();
            } catch {
              setLogoutError(true);
            } finally {
              setSigningOut(false);
            }
          }}
          className="mt-2"
        >
          <LogOut aria-hidden="true" className="h-4 w-4 mr-2" />
          Sign out
        </Button>
        {logoutError && (
          <p role="alert" className="text-amber-200">
            Sign-out could not be confirmed. Retry when online.
          </p>
        )}
      </div>
    </>
  );
  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-100">
      <aside className="hidden md:flex w-64 flex-col shrink-0 border-r border-slate-700 bg-slate-950">
        {sidebar}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden bg-slate-950 flex flex-col">
          <Button
            variant="ghost"
            className="self-end m-2"
            aria-label="Close owner navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X />
          </Button>
          {sidebar}
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-700">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              className="md:hidden"
              aria-label="Open owner navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu />
            </Button>
            <span className="text-sm text-amber-200">
              Disconnected-bank internal prototype
            </span>
          </div>
          <Link
            className={`${linkClass} flex items-center gap-2 text-sm`}
            href={scopedHref("/notifications", tenantId)}
            aria-label={`My inbox${inbox.data ? `, ${inbox.data.unreadCount} unread` : ", count unavailable"}`}
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {inbox.isError
              ? "Inbox unavailable"
              : inbox.data
                ? `${inbox.data.unreadCount} unread`
                : "Inbox"}
          </Link>
        </header>
        <main
          id="owner-main"
          className="flex-1 min-w-0 overflow-y-auto p-4 md:p-6"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
