import {
  Bell,
  Boxes,
  CalendarClock,
  CreditCard,
  Package,
  Plus,
  ReceiptText,
  RefreshCw,
  Tags,
  UserPlus,
  UserRound,
  Wallet,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RoleBadge } from "@/components/ui/role-badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoneyDisplay, getCurrencyMetadata } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { isBaseCurrencyLocked } from "@/modules/organizations/service";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { getOperationalDashboardData } from "@/modules/reports/service";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default async function DashboardPage() {
  const ctx = await requireTenantContext({
    permissions: { organization: ["read"] },
  });

  const ops = await getOperationalDashboardData({
    organizationId: ctx.organization.id,
    includeRecentRenewals: false,
  });

  const currencyMeta = getCurrencyMetadata(ctx.organization.baseCurrency);
  const baseCurrencyLocked = isBaseCurrencyLocked(ctx.organization);
  const canCreateSale = hasRolePermission(ctx.membership.role, {
    sales: ["create"],
  });
  const canCreateCustomer = hasRolePermission(ctx.membership.role, {
    customers: ["create"],
  });
  const canCreateProduct = hasRolePermission(ctx.membership.role, {
    products: ["create"],
  });
  const canReadInventory = hasRolePermission(ctx.membership.role, {
    inventory: ["read"],
  });
  const canReadPayments = hasRolePermission(ctx.membership.role, {
    payments: ["read"],
  });
  const canReadResources = hasRolePermission(ctx.membership.role, {
    resources: ["read"],
  });
  const canReadProcurement = hasRolePermission(ctx.membership.role, {
    procurement: ["read"],
  });

  const actionTasks = [
    ...(ops.expiringSoonCount + ops.pastDueCount > 0
      ? [
          {
            label: `${ops.expiringSoonCount + ops.pastDueCount} subscription renewal(s) need attention`,
            detail: `${ops.pastDueCount} past due · ${ops.expiringSoonCount} expiring in 7 days`,
            href: "/renewals",
            cta: "Open queue",
            tone: "warn" as const,
          },
        ]
      : []),
    ...(ops.pendingBalancesByCurrency.length > 0
      ? [
          {
            label: `Outstanding customer payments (${ops.pendingBalancesByCurrency.length} ${ops.pendingBalancesByCurrency.length === 1 ? "currency" : "currencies"})`,
            detail: ops.pendingBalancesByCurrency
              .map((b) => formatMoneyDisplay(b.totalMinor, b.currency))
              .join(", "),
            href: "/sales?status=due",
            cta: "View dues",
            tone: "warn" as const,
          },
        ]
      : []),
    ...(canReadInventory && ops.taskCounts.lowStockItems > 0
      ? [
          {
            label: `${ops.taskCounts.lowStockItems} physical inventory item(s) low or out of stock`,
            detail: "Review stock levels and record receipts",
            href: "/inventory",
            cta: "Manage stock",
            tone: "warn" as const,
          },
        ]
      : []),
    ...(canReadResources && ops.taskCounts.fullDigitalAccounts > 0
      ? [
          {
            label: `${ops.taskCounts.fullDigitalAccounts} digital account(s) at full seat capacity`,
            detail: "Consider adding capacity before new allocations",
            href: "/resources/accounts",
            cta: "View accounts",
            tone: "info" as const,
          },
        ]
      : []),
    ...(canReadProcurement && ops.taskCounts.unpaidPurchaseOrders > 0
      ? [
          {
            label: `${ops.taskCounts.unpaidPurchaseOrders} supplier purchase order(s) with balance due`,
            detail: "Record partial or full supplier payments",
            href: "/procurement/orders",
            cta: "Open orders",
            tone: "info" as const,
          },
        ]
      : []),
  ];

  const totalTrackedSubs =
    ops.activeCount +
    ops.pendingPaymentCount +
    ops.pastDueCount +
    ops.expiredCount;

  const statusBreakdown = [
    {
      label: "Active",
      count: ops.activeCount,
      color: "#2563eb",
      pct: totalTrackedSubs > 0 ? Math.round((ops.activeCount / totalTrackedSubs) * 100) : 0,
    },
    {
      label: "Expiring in 7d",
      count: ops.expiringSoonCount,
      color: "#0ea5e9",
      pct: totalTrackedSubs > 0 ? Math.round((ops.expiringSoonCount / totalTrackedSubs) * 100) : 0,
    },
    {
      label: "Awaiting payment",
      count: ops.pendingPaymentCount,
      color: "#14b8a6",
      pct: totalTrackedSubs > 0 ? Math.round((ops.pendingPaymentCount / totalTrackedSubs) * 100) : 0,
    },
    {
      label: "Past due",
      count: ops.pastDueCount,
      color: "#f59e0b",
      pct: totalTrackedSubs > 0 ? Math.round((ops.pastDueCount / totalTrackedSubs) * 100) : 0,
    },
    {
      label: "Expired",
      count: ops.expiredCount,
      color: "#94a3b8",
      pct: totalTrackedSubs > 0 ? Math.round((ops.expiredCount / totalTrackedSubs) * 100) : 0,
    },
  ];

  const lifecycleSteps = [
    {
      label: "Customers",
      metric: `${ops.totalCustomers} total`,
      href: "/customers",
      icon: UserRound,
      bg: "var(--accent-blue-soft)",
      fg: "var(--accent-blue)",
    },
    {
      label: "Catalog Plans",
      metric: "Pricing & terms",
      href: "/plans",
      icon: Tags,
      bg: "#eef2ff",
      fg: "#4f46e5",
    },
    {
      label: "Sales Ledger",
      metric:
        ops.pendingBalancesByCurrency.length > 0
          ? `${ops.pendingBalancesByCurrency.length} currency due`
          : "No balance due",
      href: "/sales",
      icon: ReceiptText,
      bg: "var(--accent-soft)",
      fg: "var(--accent)",
    },
    {
      label: "Subscriptions",
      metric: `${ops.activeCount} active`,
      href: "/subscriptions",
      icon: RefreshCw,
      bg: "#ecfeff",
      fg: "#0e7490",
    },
    {
      label: "Renewal Queue",
      metric: `${ops.expiringSoonCount + ops.pastDueCount} need action`,
      href: "/renewals",
      icon: CalendarClock,
      bg: "var(--status-warn-bg)",
      fg: "var(--status-warn-fg)",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            className="m-0 text-2xl font-bold tracking-tight sm:text-3xl"
            style={{ color: "var(--text-primary)" }}
          >
            Operations Dashboard
          </h1>
          <p
            className="m-0 mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            {ctx.organization.name}, Base currency{" "}
            <span className="font-mono font-semibold">{currencyMeta.code}</span>{" "}
            ({baseCurrencyLocked ? "locked" : "editable pre-ledger"}),{" "}
            <span className="tabular-nums">{ctx.organization.timezone}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <RoleBadge role={ctx.membership.role} />
          {canCreateCustomer ? (
            <Link href="/customers" className="btn-secondary text-sm">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Add customer
            </Link>
          ) : null}
          {canCreateSale ? (
            <Link href="/sales/new" className="btn-primary text-sm">
              <Plus className="h-4 w-4" aria-hidden="true" />
              New sale
            </Link>
          ) : null}
        </div>
      </div>

      {/* Unified Quick Actions Bar */}
      <nav aria-label="Quick business actions" className="flex flex-wrap items-center gap-2">
        {canCreateProduct ? (
          <Link href="/products" className="btn-secondary px-3 py-1.5 text-xs">
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Add product
          </Link>
        ) : null}
        {canReadPayments ? (
          <Link href="/payments" className="btn-secondary px-3 py-1.5 text-xs">
            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            Payments &amp; collections
          </Link>
        ) : null}
        <Link href="/renewals" className="btn-secondary px-3 py-1.5 text-xs">
          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
          Process renewals
        </Link>
        {canReadInventory ? (
          <Link href="/inventory" className="btn-secondary px-3 py-1.5 text-xs">
            <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
            Manage inventory
          </Link>
        ) : null}
        <Link href="/sales?status=due" className="btn-secondary px-3 py-1.5 text-xs">
          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
          View outstanding dues
        </Link>
      </nav>

      {/* 4 Clickable Icon-Tinted KPI Cards (Real Data Only) */}
      <section aria-labelledby="kpi-heading">
        <h2 id="kpi-heading" className="visually-hidden">
          Operational summary metrics
        </h2>
        <dl className="m-0 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Link
            href="/subscriptions?status=active"
            className="surface-card block p-5 no-underline transition-colors hover:border-[var(--border-strong)]"
            style={{ color: "inherit" }}
          >
            <div className="flex items-start justify-between gap-3">
              <dt
                className="text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                Active subscriptions
              </dt>
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--accent-blue-soft)",
                  color: "var(--accent-blue)",
                }}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <dd className="m-0 mt-3 text-3xl font-bold tracking-tight tabular-nums">
              {ops.activeCount}
            </dd>
            <dd
              className="m-0 mt-1.5 text-xs tabular-nums"
              style={{ color: "var(--text-secondary)" }}
            >
              {ops.expiredCount} expired · {ops.pendingPaymentCount} awaiting payment
            </dd>
          </Link>

          <Link
            href="/subscriptions?status=expiring_soon"
            className="surface-card block p-5 no-underline transition-colors hover:border-[var(--border-strong)]"
            style={{ color: "inherit" }}
          >
            <div className="flex items-start justify-between gap-3">
              <dt
                className="text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                Expiring in 7 days
              </dt>
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--status-warn-bg)",
                  color: "var(--status-warn-fg)",
                }}
              >
                <CalendarClock className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <dd
              className="m-0 mt-3 text-3xl font-bold tracking-tight tabular-nums"
              style={{
                color:
                  ops.expiringSoonCount > 0
                    ? "var(--status-warn-fg)"
                    : "var(--text-primary)",
              }}
            >
              {ops.expiringSoonCount}
            </dd>
            <dd
              className="m-0 mt-1.5 text-xs tabular-nums"
              style={{ color: "var(--text-secondary)" }}
            >
              {ops.pastDueCount} currently past due
            </dd>
          </Link>

          <Link
            href="/sales?status=due"
            className="surface-card block p-5 no-underline transition-colors hover:border-[var(--border-strong)]"
            style={{ color: "inherit" }}
          >
            <div className="flex items-start justify-between gap-3">
              <dt
                className="text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                Pending balances
              </dt>
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                <Wallet className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            {ops.pendingBalancesByCurrency.length === 0 ? (
              <dd className="m-0 mt-3 text-3xl font-bold tracking-tight tabular-nums">
                {formatMoneyDisplay(0n, currencyMeta.code)}
              </dd>
            ) : (
              <dd className="m-0 mt-3 space-y-1 text-base font-bold tabular-nums">
                {ops.pendingBalancesByCurrency.map((bal) => (
                  <div key={bal.currency}>
                    {formatMoneyDisplay(bal.totalMinor, bal.currency)}
                  </div>
                ))}
              </dd>
            )}
            <dd
              className="m-0 mt-1.5 text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              {ops.pendingBalancesByCurrency.length === 0
                ? "No unpaid balances due"
                : "Currencies separated strictly"}
            </dd>
          </Link>

          <Link
            href="/customers"
            className="surface-card block p-5 no-underline transition-colors hover:border-[var(--border-strong)]"
            style={{ color: "inherit" }}
          >
            <div className="flex items-start justify-between gap-3">
              <dt
                className="text-xs font-semibold"
                style={{ color: "var(--text-muted)" }}
              >
                Total customers
              </dt>
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <UserRound className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <dd className="m-0 mt-3 text-3xl font-bold tracking-tight tabular-nums">
              {ops.totalCustomers}
            </dd>
            <dd
              className="m-0 mt-1.5 inline-flex items-center gap-1.5 text-xs tabular-nums"
              style={{ color: "var(--text-secondary)" }}
            >
              <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {`Admin alerts: ${ops.deliveryStats.delivered + ops.deliveryStats.sent} sent, ${ops.deliveryStats.queued} queued, ${ops.deliveryStats.failed} failed`}
            </dd>
          </Link>
        </dl>
      </section>

      {/* Business Task Center (Today's Priorities) */}
      {actionTasks.length > 0 ? (
        <section
          aria-labelledby="task-center-heading"
          className="surface-card p-5"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2
                id="task-center-heading"
                className="m-0 text-base font-bold tracking-tight"
              >
                Today&apos;s priorities ({actionTasks.length})
              </h2>
              <p
                className="m-0 mt-0.5 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Internal operational tasks only — customers are never contacted automatically
              </p>
            </div>
          </div>
          <ul className="m-0 grid list-none gap-2.5 p-0 md:grid-cols-2" role="list">
            {actionTasks.map((task) => (
              <li
                key={task.href + task.label}
                className="surface-card-soft flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="m-0 text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                    {task.label}
                  </p>
                  <p className="m-0 mt-0.5 text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {task.detail}
                  </p>
                </div>
                <Link
                  href={task.href}
                  className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                >
                  {task.cta}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Main Two-Column Operations Grid */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section
          aria-labelledby="urgent-queue-heading"
          className="surface-card flex flex-col p-5 lg:col-span-7"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2
                id="urgent-queue-heading"
                className="m-0 text-base font-bold tracking-tight"
              >
                Urgent renewal queue
              </h2>
              <p
                className="m-0 mt-0.5 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Past due or expiring within the next 7 days
              </p>
            </div>
            <Link
              href="/renewals"
              className="text-xs font-semibold no-underline hover:underline"
              style={{ color: "var(--accent-blue)" }}
            >
              View all
            </Link>
          </div>

          {ops.urgentRenewals.length === 0 ? (
            <div className="surface-card-soft flex items-center gap-4 px-5 py-6">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  color: "var(--text-muted)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <CalendarClock className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p
                  className="m-0 text-sm font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  No urgent renewals right now
                </p>
                <p
                  className="m-0 mt-0.5 text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  {ops.expiredCount > 0
                    ? `No active subscriptions expiring in 7 days. ${ops.expiredCount} expired subscription(s) can still be renewed in the Renewal Queue.`
                    : "Subscriptions entering the 7-day expiry window or past due will appear here automatically."}
                </p>
              </div>
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="urgent-queue-caption"
              className="overflow-x-auto rounded-xl"
              style={{ border: "1px solid var(--border-subtle)" }}
            >
              <table className="data-table">
                <caption id="urgent-queue-caption" className="visually-hidden">
                  Subscriptions expiring within 7 days or past due
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col">Plan</th>
                    <th scope="col">Status</th>
                    <th scope="col">Period end</th>
                    <th scope="col">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {ops.urgentRenewals.map((row) => (
                    <tr key={row.sub.id}>
                      <th scope="row" className="font-normal">
                        <Link
                          href={`/subscriptions/${row.sub.id}`}
                          className="font-semibold no-underline hover:underline"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {row.customerName}
                        </Link>
                      </th>
                      <td className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        {row.productName} ({row.planName})
                      </td>
                      <td>
                        <StatusBadge status={row.sub.status} />
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                        {row.sub.currentPeriodEnd?.toISOString().slice(0, 10) ?? "—"}
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                        {formatMoneyDisplay(row.sub.priceMinor, row.sub.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Subscription Status Distribution (Real Counts) */}
        <section
          aria-labelledby="status-dist-heading"
          className="surface-card flex flex-col p-5 lg:col-span-5"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2
                id="status-dist-heading"
                className="m-0 text-base font-bold tracking-tight"
              >
                Subscription status
              </h2>
              <p
                className="m-0 mt-0.5 text-xs tabular-nums"
                style={{ color: "var(--text-muted)" }}
              >
                {totalTrackedSubs} tracked subscriptions
              </p>
            </div>
            <Link
              href="/subscriptions"
              className="text-xs font-semibold no-underline hover:underline"
              style={{ color: "var(--accent-blue)" }}
            >
              Manage
            </Link>
          </div>

          <div className="flex flex-1 flex-col justify-between space-y-4">
            <div
              className="flex h-3 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--bg-subtle)" }}
              aria-hidden="true"
            >
              {totalTrackedSubs === 0 ? (
                <div className="h-full w-full" style={{ backgroundColor: "var(--bg-subtle)" }} />
              ) : (
                statusBreakdown
                  .filter((s) => s.label !== "Expiring in 7d" && s.count > 0)
                  .map((seg) => (
                    <div
                      key={seg.label}
                      style={{
                        width: `${Math.max(4, seg.pct)}%`,
                        backgroundColor: seg.color,
                      }}
                    />
                  ))
              )}
            </div>

            <ul className="m-0 list-none space-y-3 p-0" role="list">
              {statusBreakdown.map((item) => (
                <li
                  key={item.label}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span style={{ color: "var(--text-secondary)" }}>
                      {item.label}
                    </span>
                  </span>
                  <span className="flex items-center gap-3 tabular-nums">
                    <span
                      className="w-16 overflow-hidden rounded-full"
                      style={{
                        height: 6,
                        backgroundColor: "var(--bg-subtle)",
                      }}
                      aria-hidden="true"
                    >
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${item.pct}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </span>
                    <span className="w-8 text-right text-xs font-semibold">
                      {item.count}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* Bottom Row: Lifecycle Overview Strip + Recent Payments */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-12">
        <section
          aria-labelledby="lifecycle-heading"
          className="surface-card min-w-0 p-5 lg:col-span-7"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2
                id="lifecycle-heading"
                className="m-0 text-base font-bold tracking-tight"
              >
                Subscription lifecycle
              </h2>
              <p
                className="m-0 mt-0.5 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Direct access to each stage of your recurring workflow
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {lifecycleSteps.map((step) => {
              const Icon = step.icon;
              return (
                <Link
                  key={step.href}
                  href={step.href}
                  className="surface-card-soft flex flex-col items-center gap-2 p-3.5 text-center no-underline transition-colors hover:border-[var(--border-strong)]"
                >
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-xl"
                    style={{ backgroundColor: step.bg, color: step.fg }}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span
                    className="text-xs font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {step.label}
                  </span>
                  <span
                    className="text-[11px] tabular-nums"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {step.metric}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="recent-payments-heading"
          className="surface-card flex min-w-0 flex-col p-5 lg:col-span-5"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2
                id="recent-payments-heading"
                className="m-0 text-base font-bold tracking-tight"
              >
                Recent payments
              </h2>
              <p
                className="m-0 mt-0.5 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Latest recorded collections
              </p>
            </div>
            <Link
              href="/payments"
              className="text-xs font-semibold no-underline hover:underline"
              style={{ color: "var(--accent-blue)" }}
            >
              View all
            </Link>
          </div>

          {ops.recentPayments.length === 0 ? (
            <div className="surface-card-soft flex flex-1 flex-col items-center justify-center px-6 py-8 text-center">
              <CreditCard
                className="mb-2 h-6 w-6"
                style={{ color: "var(--text-muted)" }}
                aria-hidden="true"
              />
              <p
                className="m-0 text-sm font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                No payments recorded yet
              </p>
              <p
                className="m-0 mt-1 text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Create a sale to begin tracking collections.
              </p>
            </div>
          ) : (
            <ul className="m-0 list-none space-y-2.5 p-0" role="list">
              {ops.recentPayments.map((row) => (
                <li
                  key={row.payment.id}
                  className="surface-card-soft flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: "var(--accent-soft)",
                        color: "var(--accent)",
                      }}
                    >
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="m-0 truncate text-xs font-semibold">
                        <Link
                          href={`/sales/${row.payment.saleId}`}
                          className="no-underline hover:underline"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {row.customerName}
                        </Link>
                      </p>
                      <p
                        className="m-0 truncate text-[11px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {row.saleNumber} ·{" "}
                        {row.payment.paymentMethod.replace("_", " ")}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="m-0 font-mono text-xs font-bold tabular-nums">
                      {formatMoneyDisplay(
                        row.payment.amountMinor,
                        row.payment.currency,
                      )}
                    </p>
                    <StatusBadge status={row.payment.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
