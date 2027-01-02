"use client";

import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  CreditCard,
  FileClock,
  KeyRound,
  LayoutGrid,
  LogOut,
  MailPlus,
  Menu,
  Package,
  PlugZap,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Tags,
  TrendingUp,
  Truck,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState } from "react";
import { BrandMark } from "@/components/ui/brand-mark";
import { RoleBadge } from "@/components/ui/role-badge";
import type { OrganizationRole } from "@/db/schema";
import { authClient } from "@/modules/auth/client";
import { hasRolePermission } from "@/modules/rbac/permissions";
import {
  OrganizationSwitcher,
  type SwitcherOrgOption,
} from "./organization-switcher";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutGrid;
  visible: (role: OrganizationRole) => boolean;
}

interface NavGroup {
  title: string;
  defaultOpen?: boolean;
  items: ReadonlyArray<NavItem>;
}

const NAV_GROUPS: ReadonlyArray<NavGroup> = [
  {
    title: "Overview",
    defaultOpen: true,
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: LayoutGrid,
        visible: () => true,
      },
      {
        href: "/renewals",
        label: "Renewal Queue",
        icon: CalendarClock,
        visible: (role) => hasRolePermission(role, { renewals: ["read"] }),
      },
    ],
  },
  {
    title: "Sales & Customers",
    defaultOpen: true,
    items: [
      {
        href: "/customers",
        label: "Customers",
        icon: UserRound,
        visible: (role) => hasRolePermission(role, { customers: ["read"] }),
      },
      {
        href: "/sales/new",
        label: "Create Sale",
        icon: Plus,
        visible: (role) => hasRolePermission(role, { sales: ["create"] }),
      },
      {
        href: "/sales",
        label: "Sales History",
        icon: ReceiptText,
        visible: (role) => hasRolePermission(role, { sales: ["read"] }),
      },
      {
        href: "/payments",
        label: "Payments",
        icon: CreditCard,
        visible: (role) => hasRolePermission(role, { payments: ["read"] }),
      },
      {
        href: "/refunds",
        label: "Refunds",
        icon: RotateCcw,
        visible: (role) => hasRolePermission(role, { payments: ["read"] }),
      },
    ],
  },
  {
    title: "Subscriptions",
    defaultOpen: true,
    items: [
      {
        href: "/subscriptions",
        label: "All Subscriptions",
        icon: RefreshCw,
        visible: (role) => hasRolePermission(role, { subscriptions: ["read"] }),
      },
      {
        href: "/renewals/calendar",
        label: "Renewal Calendar",
        icon: CalendarDays,
        visible: (role) => hasRolePermission(role, { renewals: ["read"] }),
      },
      {
        href: "/resources/accounts",
        label: "Digital Accounts",
        icon: KeyRound,
        visible: (role) => hasRolePermission(role, { resources: ["read"] }),
      },
      {
        href: "/resources/allocations",
        label: "Allocation History",
        icon: RefreshCw,
        visible: (role) => hasRolePermission(role, { resources: ["read"] }),
      },
    ],
  },
  {
    title: "Products & Inventory",
    defaultOpen: true,
    items: [
      {
        href: "/products",
        label: "Products",
        icon: Package,
        visible: (role) => hasRolePermission(role, { products: ["read"] }),
      },
      {
        href: "/plans",
        label: "Plans",
        icon: Tags,
        visible: (role) => hasRolePermission(role, { products: ["read"] }),
      },
      {
        href: "/inventory",
        label: "Physical Inventory",
        icon: Boxes,
        visible: (role) => hasRolePermission(role, { inventory: ["read"] }),
      },
      {
        href: "/procurement/suppliers",
        label: "Suppliers",
        icon: Truck,
        visible: (role) => hasRolePermission(role, { procurement: ["read"] }),
      },
      {
        href: "/procurement/orders",
        label: "Purchase Orders",
        icon: ShoppingCart,
        visible: (role) => hasRolePermission(role, { procurement: ["read"] }),
      },
    ],
  },
  {
    title: "Reports",
    items: [
      {
        href: "/finance",
        label: "Finance & Accounting",
        icon: CreditCard,
        visible: (role) => hasRolePermission(role, { finance: ["read"] }),
      },
      {
        href: "/analytics",
        label: "Analytics & Profit",
        icon: TrendingUp,
        visible: (role) => hasRolePermission(role, { reports: ["read"] }),
      },
      {
        href: "/reports",
        label: "Financial Reports",
        icon: BarChart3,
        visible: (role) => hasRolePermission(role, { reports: ["read"] }),
      },
    ],
  },
  {
    title: "Settings & Admin",
    items: [
      {
        href: "/staff",
        label: "Staff Members",
        icon: Users,
        visible: (role) => hasRolePermission(role, { members: ["read"] }),
      },
      {
        href: "/invitations",
        label: "Invitations",
        icon: MailPlus,
        visible: (role) => hasRolePermission(role, { members: ["read"] }),
      },
      {
        href: "/staff/roles",
        label: "Roles & Permissions",
        icon: ShieldCheck,
        visible: (role) => hasRolePermission(role, { members: ["read"] }),
      },
      {
        href: "/settings/integrations",
        label: "Integrations (BYOK)",
        icon: PlugZap,
        visible: (role) => hasRolePermission(role, { settings: ["read"] }),
      },
      {
        href: "/notifications/settings",
        label: "Admin Alert Settings",
        icon: Settings,
        visible: (role) => hasRolePermission(role, { settings: ["read"] }),
      },
      {
        href: "/notifications",
        label: "Delivery History",
        icon: Bell,
        visible: (role) => hasRolePermission(role, { settings: ["read"] }),
      },
      {
        href: "/exchange-rates",
        label: "Exchange Rates",
        icon: ArrowLeftRight,
        visible: (role) => hasRolePermission(role, { organization: ["read"] }),
      },
      {
        href: "/settings",
        label: "Org Settings",
        icon: Settings,
        visible: (role) =>
          hasRolePermission(role, { settings: ["read"] }) ||
          hasRolePermission(role, { organization: ["update"] }),
      },
      {
        href: "/activity-logs",
        label: "Activity Logs",
        icon: FileClock,
        visible: (role) => hasRolePermission(role, { activity_logs: ["read"] }),
      },
    ],
  },
];

function isNavItemActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (
    href === "/dashboard" ||
    href === "/renewals" ||
    href === "/notifications"
  ) {
    return false;
  }
  if (href === "/sales") {
    return pathname.startsWith("/sales/") && pathname !== "/sales/new";
  }
  return pathname.startsWith(`${href}/`);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function AppShell({
  user,
  activeOrg,
  organizations,
  emailConfigured,
  children,
}: {
  user: { name: string; email: string };
  activeOrg: SwitcherOrgOption & { timezone: string };
  organizations: SwitcherOrgOption[];
  emailConfigured: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [emailBannerDismissed, setEmailBannerDismissed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const g of NAV_GROUPS) {
      initial[g.title] = Boolean(
        g.defaultOpen || g.items.some((it) => isNavItemActive(pathname, it.href)),
      );
    }
    return initial;
  });

  function toggleGroup(title: string) {
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }));
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await authClient.signOut();
      router.push("/login");
      router.refresh();
    } catch {
      router.push("/login");
    } finally {
      setSigningOut(false);
    }
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      router.push("/customers");
      return;
    }
    router.push(`/customers?search=${encodeURIComponent(q)}`);
  }

  const canReadNotifications = hasRolePermission(activeOrg.role, {
    settings: ["read"],
  });

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row lg:gap-4 lg:p-3">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Mobile header */}
      <header
        className="flex items-center justify-between px-4 py-3 lg:hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderBottom: "1px solid var(--border-subtle)",
          boxShadow: "var(--surface-shadow-sm)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark size={30} />
          <div className="min-w-0">
            <span className="block truncate text-sm font-bold tracking-tight">
              {activeOrg.name}
            </span>
            <span
              className="block text-xs tabular-nums"
              style={{ color: "var(--text-muted)" }}
            >
              {activeOrg.baseCurrency}, {activeOrg.timezone}
            </span>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={mobileOpen}
          aria-controls="workspace-sidebar"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="btn-secondary px-2.5 py-1.5"
        >
          {mobileOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </header>

      {/* Floating FlowHub Sidebar */}
      <aside
        id="workspace-sidebar"
        className={`${mobileOpen ? "flex" : "hidden"
          } sidebar-scroll w-full shrink-0 flex-col justify-between p-4 lg:sticky lg:top-3 lg:flex lg:h-[calc(100dvh-1.5rem)] lg:w-[17rem] lg:overflow-y-auto lg:rounded-2xl`}
        style={{
          backgroundColor: "var(--bg-sidebar)",
          border: "1px solid var(--border-subtle)",
          boxShadow: "var(--surface-shadow)",
          backdropFilter: "blur(8px)",
        }}
      >
        <div className="space-y-3.5">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 px-1 no-underline"
          >
            <BrandMark size={32} />
            <div className="min-w-0">
              <span
                className="block truncate text-sm font-bold tracking-tight"
                style={{ color: "var(--text-primary)" }}
              >
                Subscription Ledger
              </span>
              <span
                className="block text-[11px] font-medium"
                style={{ color: "var(--text-muted)" }}
              >
                Recurring operations
              </span>
            </div>
          </Link>

          <OrganizationSwitcher
            activeOrg={activeOrg}
            organizations={organizations}
          />

          <nav aria-label="Primary" className="space-y-2">
            {NAV_GROUPS.map((group) => {
              const items = group.items.filter((it) => it.visible(activeOrg.role));
              if (items.length === 0) return null;
              const groupHasActive = items.some((it) =>
                isNavItemActive(pathname, it.href),
              );
              const isOpen = groupHasActive || Boolean(openGroups[group.title]);
              const listId = `nav-group-${group.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
              return (
                <div key={group.title}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={listId}
                    onClick={() => toggleGroup(group.title)}
                    className="mb-1 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold tracking-wide transition-colors hover:bg-[var(--bg-subtle)]"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    <span>{group.title}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen ? (
                    <ul id={listId} className="m-0 list-none space-y-0.5 p-0" role="list">
                      {items.map((item) => {
                        const Icon = item.icon;
                        const isActive = isNavItemActive(pathname, item.href);
                        return (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              aria-current={isActive ? "page" : undefined}
                              onClick={() => setMobileOpen(false)}
                              className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm font-medium no-underline transition-colors"
                              style={{
                                backgroundColor: isActive
                                  ? "var(--accent-blue-soft)"
                                  : "transparent",
                                color: isActive
                                  ? "var(--accent-blue)"
                                  : "var(--text-secondary)",
                                fontWeight: isActive ? 600 : 500,
                              }}
                            >
                              <Icon
                                className="h-4 w-4 shrink-0"
                                style={{
                                  color: isActive
                                    ? "var(--accent-blue)"
                                    : "var(--text-muted)",
                                }}
                                aria-hidden="true"
                              />
                              <span className="truncate">{item.label}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              );
            })}
          </nav>
        </div>

        <div
          className="mt-6 space-y-3 pt-4"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5 px-1 lg:hidden">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
              style={{
                backgroundColor: "var(--accent-blue-soft)",
                color: "var(--accent-blue)",
              }}
            >
              {getInitials(user.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-sm font-semibold">{user.name}</p>
              <p
                className="m-0 truncate text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                {user.email}
              </p>
            </div>
            <RoleBadge role={activeOrg.role} />
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="btn-secondary w-full justify-center text-sm"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </aside>

      {/* Main workspace viewport */}
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {/* Desktop Floating Top Navigation Bar */}
        <header
          className="hidden items-center justify-between gap-4 rounded-2xl px-4 py-2.5 lg:flex"
          style={{
            backgroundColor: "var(--bg-sidebar)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "var(--surface-shadow-sm)",
            backdropFilter: "blur(8px)",
          }}
        >
          <form
            onSubmit={handleSearchSubmit}
            className="relative flex w-full max-w-md items-center"
            role="search"
          >
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4"
              style={{ color: "var(--text-muted)" }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customers by name, email, or code..."
              aria-label="Search customers"
              className="field-input rounded-xl py-2 pl-9 pr-3 text-sm"
              style={{
                minBlockSize: "2.375rem",
                backgroundColor: "var(--bg-subtle)",
                borderColor: "transparent",
              }}
            />
          </form>

          <div className="flex items-center gap-3">
            {canReadNotifications ? (
              <Link
                href="/notifications"
                aria-label="View notification delivery history"
                className="flex h-9 w-9 items-center justify-center rounded-xl transition-colors"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : null}

            <div
              className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-3"
              style={{
                backgroundColor: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                style={{
                  background: "linear-gradient(135deg, #2563eb 0%, #0f766e 100%)",
                  color: "#ffffff",
                }}
              >
                {getInitials(user.name)}
              </span>
              <div className="min-w-0 leading-tight">
                <p className="m-0 truncate text-xs font-semibold">
                  {user.name}
                </p>
                <p
                  className="m-0 truncate text-[11px] capitalize"
                  style={{ color: "var(--text-muted)" }}
                >
                  {activeOrg.role} · {activeOrg.baseCurrency}
                </p>
              </div>
            </div>
          </div>
        </header>

        {!emailConfigured && !emailBannerDismissed ? (
          <div
            role="status"
            className="mx-4 flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2 text-xs lg:mx-0"
            style={{
              backgroundColor: "var(--status-warn-bg)",
              color: "var(--status-warn-fg)",
              border: "1px solid color-mix(in srgb, var(--status-warn-fg) 22%, transparent)",
            }}
          >
            <span>
              <strong>Email delivery unconfigured:</strong> Set{" "}
              <code className="font-mono text-[11px]">RESEND_API_KEY</code> and{" "}
              <code className="font-mono text-[11px]">EMAIL_FROM</code> to send
              verification, reset, and reminder emails externally.
            </span>
            <span className="flex items-center gap-3">
              {canReadNotifications ? (
                <Link
                  href="/notifications/settings"
                  className="font-semibold underline underline-offset-2"
                  style={{ color: "var(--status-warn-fg)" }}
                >
                  Reminder settings
                </Link>
              ) : null}
              <button
                type="button"
                onClick={() => setEmailBannerDismissed(true)}
                aria-label="Dismiss email delivery notice for this session view"
                className="rounded-md p-0.5 transition-opacity hover:opacity-75"
                style={{ color: "var(--status-warn-fg)" }}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          </div>
        ) : null}

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 pb-8 pt-2 sm:px-6 lg:px-1"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
