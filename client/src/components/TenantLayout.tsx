import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  LayoutDashboard,
  Server,
  Users,
  Activity,
  ShieldCheck,
  CreditCard,
  BarChart3,
  MessageSquare,
  AlertTriangle,
  Database,
  Network,
  Settings,
  ChevronDown,
  ChevronRight,
  Menu,
  LogOut,
  Building2,
  Cpu,
  Globe,
  Zap,
  FileText,
  TrendingUp,
  Monitor,
  Smartphone,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { matchesOverviewRoute } from "@/lib/overview-state";

const TENANT_ID = 4; // First Bank Nigeria demo tenant

interface NavItem {
  label: string;
  icon: React.ReactNode;
  path: string;
  badge?: string;
  children?: { label: string; path: string; icon?: React.ReactNode }[];
}

const navItems: NavItem[] = [
  {
    label: "Overview",
    icon: <LayoutDashboard size={16} />,
    path: "/tenant/overview",
  },
  {
    label: "Deployment",
    icon: <Server size={16} />,
    path: "/tenant/deployment",
  },
  {
    label: "AI Agent Network",
    icon: <Cpu size={16} />,
    path: "/tenant/agents",
    children: [
      {
        label: "Conversational AI",
        path: "/tenant/agents/conversational",
        icon: <MessageSquare size={14} />,
      },
      {
        label: "Fraud Detection",
        path: "/tenant/agents/fraud",
        icon: <ShieldCheck size={14} />,
      },
      {
        label: "Credit Risk",
        path: "/tenant/agents/credit",
        icon: <CreditCard size={14} />,
      },
      {
        label: "Personalization",
        path: "/tenant/agents/personalization",
        icon: <Zap size={14} />,
      },
      {
        label: "Predictive Analytics",
        path: "/tenant/agents/predictive",
        icon: <TrendingUp size={14} />,
      },
      {
        label: "Compliance & Reporting",
        path: "/tenant/agents/compliance",
        icon: <FileText size={14} />,
      },
      {
        label: "Data Aggregation",
        path: "/tenant/agents/data",
        icon: <Database size={14} />,
      },
      {
        label: "Smart Dashboard",
        path: "/tenant/agents/smartdashboard",
        icon: <BarChart3 size={14} />,
      },
    ],
  },
  { label: "Customers", icon: <Users size={16} />, path: "/tenant/customers" },
  {
    label: "Approval cases",
    icon: <ShieldCheck size={16} />,
    path: "/tenant/approval-cases",
  },
  {
    label: "Transactions",
    icon: <Activity size={16} />,
    path: "/tenant/transactions",
  },
  {
    label: "Channel Analytics",
    icon: <Globe size={16} />,
    path: "/tenant/channels",
  },
  {
    label: "AML & Compliance",
    icon: <AlertTriangle size={16} />,
    path: "/tenant/aml-compliance",
  },
  {
    label: "Agent Event Log",
    icon: <Activity size={16} />,
    path: "/tenant/agent-events",
  },
  {
    label: "Data Sources",
    icon: <Network size={16} />,
    path: "/tenant/data-sources",
  },
  { label: "Settings", icon: <Settings size={16} />, path: "/tenant/settings" },
];

export const DEMO_TENANT_ID = TENANT_ID;

export default function TenantLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [location] = useLocation();
  const { user, loading, isAuthenticated, logout } = useAuth();
  const [desktopCollapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expandedSections, setExpandedSections] = useState<string[]>([
    "/tenant/agents",
  ]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location]);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (media.matches) setMobileOpen(false);
    };
    media.addEventListener("change", closeOnDesktop);
    return () => media.removeEventListener("change", closeOnDesktop);
  }, []);

  if (loading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ background: "#0A0A1A" }}
      >
        <div className="text-center">
          <div
            className="w-12 h-12 rounded-full border-2 border-t-transparent animate-spin mx-auto mb-4"
            style={{ borderColor: "#00D4FF", borderTopColor: "transparent" }}
          />
          <p className="text-sm" style={{ color: "#8892A4" }}>
            Loading SmartBank AI...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-6"
        style={{ background: "#0A0A1A" }}
      >
        <div className="flex flex-col items-center gap-3">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center"
            style={{
              background: "linear-gradient(135deg, #1B365D, #00D4FF22)",
            }}
          >
            <Building2 size={32} style={{ color: "#00D4FF" }} />
          </div>
          <h1 className="text-2xl font-bold" style={{ color: "#FFFFFF" }}>
            SmartBank AI
          </h1>
          <p className="text-sm" style={{ color: "#8892A4" }}>
            Tenant Operations Portal
          </p>
          <p className="text-xs" style={{ color: "#F47558" }}>
            Powered by Infinity AI
          </p>
        </div>
        <Button
          onClick={() => (window.location.href = getLoginUrl())}
          className="px-8 py-3 font-semibold"
          style={{
            background: "linear-gradient(135deg, #00D4FF, #0066FF)",
            color: "#FFFFFF",
          }}
        >
          Sign In to Tenant Portal
        </Button>
      </div>
    );
  }

  const toggleSection = (path: string) => {
    if (desktopCollapsed) {
      setCollapsed(false);
      setExpandedSections(prev =>
        prev.includes(path) ? prev : [...prev, path]
      );
      return;
    }
    setExpandedSections(prev =>
      prev.includes(path) ? prev.filter(p => p !== path) : [...prev, path]
    );
  };

  const isActive = (path: string) => matchesOverviewRoute(location, path);

  const sidebarContent = (mobile = false) => {
    const collapsed = desktopCollapsed && !mobile;
    return (
      <div
        className="flex flex-col h-full min-h-0"
        onClick={event => {
          if ((event.target as HTMLElement).closest("a")) setMobileOpen(false);
        }}
      >
        {/* Logo */}
        <div className="p-4 border-b" style={{ borderColor: "#1A2744" }}>
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{
                background: "linear-gradient(135deg, #1B365D, #00D4FF33)",
              }}
            >
              <Building2 size={16} style={{ color: "#00D4FF" }} />
            </div>
            {!collapsed && (
              <div>
                <div className="text-sm font-bold" style={{ color: "#FFFFFF" }}>
                  First Bank Nigeria
                </div>
                <div className="text-xs" style={{ color: "#F47558" }}>
                  Demo tenant · ID {DEMO_TENANT_ID}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Platform badge */}
        {!collapsed && (
          <div
            className="px-4 py-2 border-b"
            style={{ borderColor: "#1A2744" }}
          >
            <div
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg"
              style={{ background: "#0D1B3E" }}
            >
              <span className="text-xs" style={{ color: "#8892A4" }}>
                SmartBank AI · Demonstration
              </span>
            </div>
          </div>
        )}

        {/* Nav */}
        <nav
          aria-label="Tenant navigation"
          className="flex-1 overflow-y-auto p-3 space-y-0.5"
        >
          {navItems.map(item => (
            <div key={item.path}>
              {item.children ? (
                <>
                  <button
                    onClick={() => {
                      if (mobile)
                        setExpandedSections(prev =>
                          prev.includes(item.path)
                            ? prev.filter(p => p !== item.path)
                            : [...prev, item.path]
                        );
                      else toggleSection(item.path);
                    }}
                    aria-label={
                      collapsed
                        ? `Expand sidebar to show ${item.label}`
                        : item.label
                    }
                    aria-expanded={
                      !collapsed && expandedSections.includes(item.path)
                    }
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-all duration-150"
                    style={{
                      color: isActive(item.path) ? "#00D4FF" : "#8892A4",
                      background: isActive(item.path)
                        ? "#00D4FF11"
                        : "transparent",
                    }}
                  >
                    <span className="flex-shrink-0">{item.icon}</span>
                    {!collapsed && (
                      <>
                        <span className="flex-1 text-sm font-medium">
                          {item.label}
                        </span>
                        {expandedSections.includes(item.path) ? (
                          <ChevronDown size={12} />
                        ) : (
                          <ChevronRight size={12} />
                        )}
                      </>
                    )}
                  </button>
                  {!collapsed && expandedSections.includes(item.path) && (
                    <div
                      className="ml-4 mt-0.5 space-y-0.5 border-l pl-3"
                      style={{ borderColor: "#1A2744" }}
                    >
                      {item.children.map(child => (
                        <Link
                          key={child.path}
                          href={child.path}
                          aria-current={
                            isActive(child.path) ? "page" : undefined
                          }
                        >
                          <div
                            className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-all duration-150 text-xs"
                            style={{
                              color: isActive(child.path)
                                ? "#00D4FF"
                                : "#8892A4",
                              background: isActive(child.path)
                                ? "#00D4FF11"
                                : "transparent",
                            }}
                            onClick={() => setMobileOpen(false)}
                          >
                            {child.icon}
                            {child.label}
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <Link
                  href={item.path}
                  aria-label={item.label}
                  aria-current={isActive(item.path) ? "page" : undefined}
                >
                  <div
                    className="flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-all duration-150"
                    style={{
                      color: isActive(item.path) ? "#00D4FF" : "#8892A4",
                      background: isActive(item.path)
                        ? "#00D4FF11"
                        : "transparent",
                    }}
                    onClick={() => setMobileOpen(false)}
                  >
                    <span className="flex-shrink-0">{item.icon}</span>
                    {!collapsed && (
                      <span className="flex-1 text-sm font-medium">
                        {item.label}
                      </span>
                    )}
                    {!collapsed && item.badge && (
                      <Badge
                        className="text-xs px-1.5 py-0"
                        style={{
                          background: "#FF4D4D22",
                          color: "#FF4D4D",
                          border: "1px solid #FF4D4D44",
                        }}
                      >
                        {item.badge}
                      </Badge>
                    )}
                  </div>
                </Link>
              )}
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t" style={{ borderColor: "#1A2744" }}>
          {!collapsed && (
            <div
              className="flex items-center gap-2 px-2 py-2 rounded-lg mb-2"
              style={{ background: "#0D1B3E" }}
            >
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold"
                style={{
                  background: "linear-gradient(135deg, #1B365D, #00D4FF)",
                }}
              >
                {user?.name?.charAt(0) ?? "U"}
              </div>
              <div className="flex-1 min-w-0">
                <div
                  className="text-xs font-medium truncate"
                  style={{ color: "#FFFFFF" }}
                >
                  {user?.name ?? "User"}
                </div>
                <div className="text-xs truncate" style={{ color: "#F47558" }}>
                  {user?.role === "analyst"
                    ? "Analyst"
                    : user?.role === "platform_owner" || user?.role === "admin"
                      ? "Platform Owner"
                      : user?.role === "tenant_admin"
                        ? "Tenant Admin"
                        : "User"}
                </div>
              </div>
              <button
                aria-label="Sign out"
                onClick={() => logout()}
                className="p-1 rounded hover:bg-white/10 transition-colors"
              >
                <LogOut size={12} style={{ color: "#8892A4" }} />
              </button>
            </div>
          )}
          <Link href="/banking/login" aria-label="Web Banking Portal">
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer text-xs transition-all hover:bg-white/5"
              style={{ color: "#8892A4" }}
            >
              <Monitor size={12} />
              {!collapsed && "Web Banking Portal"}
            </div>
          </Link>
          <Link href="/app/home" aria-label="Mobile Super-App">
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer text-xs transition-all hover:bg-white/5"
              style={{ color: "#8892A4" }}
            >
              <Smartphone size={12} />
              {!collapsed && "Mobile Super-App"}
            </div>
          </Link>
          <Link href="/dashboard" aria-label="Switch to Admin Portal">
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer text-xs transition-all"
              style={{ color: "#8892A4" }}
            >
              <LayoutDashboard size={12} />
              {!collapsed && "Switch to Admin Portal"}
            </div>
          </Link>
        </div>
      </div>
    );
  };

  return (
    <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
      <div
        className="flex h-screen overflow-hidden"
        style={{ background: "#0A0A1A", fontFamily: "'Inter', sans-serif" }}
      >
        <a
          href="#tenant-main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:bg-[#0D1527] focus:p-3 focus:text-white"
        >
          Skip to main content
        </a>
        {/* Desktop Sidebar */}
        <aside
          className="hidden lg:flex flex-col flex-shrink-0 transition-all duration-300"
          style={{
            width: desktopCollapsed ? 64 : 240,
            background: "#0D1527",
            borderRight: "1px solid #1A2744",
          }}
        >
          {sidebarContent()}
        </aside>

        <SheetContent
          side="left"
          aria-describedby={undefined}
          onCloseAutoFocus={event => {
            if (window.matchMedia("(min-width: 1024px)").matches) {
              event.preventDefault();
              document.getElementById("tenant-main")?.focus();
            }
          }}
          className="w-64 max-w-[calc(100vw-2rem)] sm:max-w-64 gap-0 p-0 border-[#1A2744] text-slate-300"
          style={{ background: "#0D1527" }}
        >
          <SheetTitle className="sr-only">Demo tenant navigation</SheetTitle>
          {sidebarContent(true)}
        </SheetContent>

        {/* Main content */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Top bar */}
          <header
            className="flex items-center gap-2 sm:gap-4 px-3 sm:px-4 h-14 flex-shrink-0"
            style={{ background: "#0D1527", borderBottom: "1px solid #1A2744" }}
          >
            <SheetTrigger asChild>
              <button
                aria-label="Open navigation"
                className="lg:hidden p-2 rounded-lg transition-colors"
                style={{ color: "#8892A4" }}
              >
                <Menu size={18} />
              </button>
            </SheetTrigger>
            <button
              aria-label={
                desktopCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              aria-expanded={!desktopCollapsed}
              onClick={() => setCollapsed(c => !c)}
              className="hidden lg:block p-2 rounded-lg transition-colors"
              style={{ color: "#8892A4" }}
            >
              <Menu size={18} />
            </button>
            <div className="flex-1 min-w-0 flex items-center gap-2">
              <span
                className="text-sm font-semibold"
                style={{ color: "#FFFFFF" }}
              >
                SmartBank AI
              </span>
              <span
                className="text-xs px-2 py-0.5 rounded-full whitespace-nowrap"
                style={{ background: "#F4755822", color: "#F47558" }}
              >
                Demo tenant
              </span>
            </div>
            <div className="hidden sm:flex items-center gap-3">
              <div
                className="flex items-center px-3 py-1.5 rounded-lg"
                style={{ background: "#0A1628", border: "1px solid #1A2744" }}
              >
                <span className="text-xs" style={{ color: "#8892A4" }}>
                  System health unverified
                </span>
              </div>
            </div>
          </header>

          {/* Page content */}
          <main
            id="tenant-main"
            tabIndex={-1}
            className="flex-1 overflow-y-auto p-3 sm:p-6"
            style={{ background: "#0A0A1A" }}
          >
            {children}
          </main>
        </div>
      </div>
    </Sheet>
  );
}
