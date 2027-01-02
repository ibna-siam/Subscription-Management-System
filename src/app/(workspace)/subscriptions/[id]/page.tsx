import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { listPlansForTenant } from "@/modules/catalog/service";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { getSubscriptionPhase16History } from "@/modules/subscriptions/onboarding-service";
import { getSubscriptionDetailForTenant } from "@/modules/subscriptions/service";
import { EditRenewalDateClient } from "./edit-renewal-date-client";
import { SubscriptionActionsClient } from "./subscription-actions-client";

export const metadata: Metadata = {
  title: "Subscription Details",
};

export default async function SubscriptionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { subscriptions: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const { id } = await params;
  let detail;
  try {
    detail = await getSubscriptionDetailForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      subscriptionId: id,
    });
  } catch {
    notFound();
  }

  const canRenew = hasRolePermission(ctx.membership.role, {
    renewals: ["initiate"],
  });
  const availablePlans =
    canRenew && ["active", "past_due", "expired"].includes(detail.subscription.status)
      ? await listPlansForTenant({
          organizationId: ctx.organization.id,
          actorRole: ctx.membership.role,
          includeInactive: false,
        })
      : [];

  const sortedPlans = [...availablePlans].sort((a, b) => {
    const aMatch = a.plan.productId === detail.subscription.productId ? 0 : 1;
    const bMatch = b.plan.productId === detail.subscription.productId ? 0 : 1;
    if (aMatch !== bMatch) return aMatch - bMatch;
    return a.productName.localeCompare(b.productName) || a.plan.name.localeCompare(b.plan.name);
  });

  const { subscription, customer, product, plan, periods, renewals } = detail;
  const phase16History = await getSubscriptionPhase16History({
    organizationId: ctx.organization.id,
    subscriptionId: subscription.id,
  });
  const canUpdateSub = hasRolePermission(ctx.membership.role, {
    subscriptions: ["update"],
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/subscriptions" className="text-xs font-medium hover:underline" style={{ color: "var(--accent-blue)" }}>
            Back to subscriptions
          </Link>
          <h1 className="m-0 mt-1 text-2xl font-semibold">
            {product.name} ({plan.name})
          </h1>
          <p className="m-0 mt-0.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            Customer:{" "}
            <Link href={`/customers/${customer.id}`} className="underline-offset-2 hover:underline">
              {customer.displayName}
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={`/customers/${customer.id}`}
            className="btn-secondary text-sm"
          >
            View customer
          </Link>
          <StatusBadge status={subscription.status} />
        </div>
      </div>

      {/* Contextual Subscription Summary */}
      <section
        aria-label="Subscription summary"
        className="surface-card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Current plan &amp; price
          </p>
          <p className="m-0 mt-1 font-mono text-sm font-semibold tabular-nums">
            {formatMoneyDisplay(subscription.priceMinor, subscription.currency)}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Current expiry (UTC)
          </p>
          <p className="m-0 mt-1 font-mono text-sm font-semibold tabular-nums">
            {subscription.currentPeriodEnd?.toISOString().slice(0, 10) ?? "Not activated"}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Renewal mode
          </p>
          <p className="m-0 mt-1 text-sm font-medium capitalize">
            {subscription.renewalMode.replace(/_/g, " ")}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Billing cycle
          </p>
          <p className="m-0 mt-1 text-sm font-medium tabular-nums">
            Every {subscription.intervalCount}{" "}
            {subscription.intervalCount === 1
              ? subscription.billingInterval
              : `${subscription.billingInterval}s`}
          </p>
        </div>
      </section>

      {subscription.upstreamActionRequired && subscription.status !== "canceled" ? (
        <AlertBanner tone="warning" title="Manual upstream provider action required">
          {subscription.upstreamActionNote ??
            "This subscription involves an external vendor account. Confirm vendor term extension manually after payment clears."}
        </AlertBanner>
      ) : null}

      {subscription.status === "canceled" && subscription.cancelReason ? (
        <AlertBanner tone="info" title="Subscription canceled">
          Reason: {subscription.cancelReason}
        </AlertBanner>
      ) : null}

      <SubscriptionActionsClient
        organizationId={ctx.organization.id}
        subscriptionId={subscription.id}
        status={subscription.status}
        canPause={hasRolePermission(ctx.membership.role, {
          subscriptions: ["pause"],
        })}
        canResume={canUpdateSub}
        canCancel={hasRolePermission(ctx.membership.role, {
          subscriptions: ["cancel"],
        })}
        canRenew={canRenew}
        currentPlanId={subscription.planId}
        replacementPlans={sortedPlans.map((p) => ({
          id: p.plan.id,
          label: `${p.productName} — ${p.plan.name} (${formatMoneyDisplay(p.plan.priceMinor, p.plan.currency)})`,
          isSameProduct: p.plan.productId === subscription.productId,
          priceDisplay: formatMoneyDisplay(p.plan.priceMinor, p.plan.currency),
          intervalLabel: `Every ${p.plan.intervalCount} ${p.plan.intervalCount === 1 ? p.plan.billingInterval : `${p.plan.billingInterval}s`}`,
        }))}
      />

      <EditRenewalDateClient
        organizationId={ctx.organization.id}
        subscriptionId={subscription.id}
        currentPeriodStart={
          subscription.currentPeriodStart?.toISOString().slice(0, 10) ?? null
        }
        currentPeriodEnd={
          subscription.currentPeriodEnd?.toISOString().slice(0, 10) ?? null
        }
        status={subscription.status}
        canEdit={canUpdateSub}
        migrationPending={phase16History.migrationPending}
      />

      {phase16History.historicalImport ? (
        <section className="surface-card space-y-2 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold">
              Historical onboarding record
            </h2>
            <Link
              href={`/sales/${phase16History.historicalImport.saleId}`}
              className="btn-secondary text-xs"
            >
              View opening balance record
            </Link>
          </div>
          <dl className="m-0 grid gap-3 text-xs sm:grid-cols-4">
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Original sale date</dt>
              <dd className="m-0 mt-0.5 font-mono font-semibold tabular-nums">
                {phase16History.historicalImport.originalSaleDate
                  .toISOString()
                  .slice(0, 10)}
              </dd>
            </div>
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Selling price</dt>
              <dd className="m-0 mt-0.5 font-mono font-semibold tabular-nums">
                {formatMoneyDisplay(
                  phase16History.historicalImport.sellingPriceMinor,
                  phase16History.historicalImport.currency,
                )}
              </dd>
            </div>
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Initial paid (pre-system)</dt>
              <dd className="m-0 mt-0.5 font-mono font-semibold tabular-nums">
                {formatMoneyDisplay(
                  phase16History.historicalImport.initialPaidMinor,
                  phase16History.historicalImport.currency,
                )}
              </dd>
            </div>
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Payment status at import</dt>
              <dd className="m-0 mt-0.5 capitalize font-semibold">
                {phase16History.historicalImport.paymentStatus.replace(/_/g, " ")}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      {phase16History.renewalDateAdjustments.length > 0 ? (
        <section className="space-y-3">
          <h2 className="m-0 text-base font-semibold">
            Renewal date adjustment history (
            {phase16History.renewalDateAdjustments.length})
          </h2>
          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="Renewal date adjustment history"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Changed at (UTC)</th>
                  <th scope="col">Period #</th>
                  <th scope="col">Previous date</th>
                  <th scope="col">New date</th>
                  <th scope="col">Reason</th>
                </tr>
              </thead>
              <tbody>
                {phase16History.renewalDateAdjustments.map((adj) => (
                  <tr key={adj.id}>
                    <td className="font-mono text-xs tabular-nums">
                      {adj.createdAt.toISOString().slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      #{adj.periodNumber}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {adj.previousPeriodEnd.toISOString().slice(0, 10)}
                    </td>
                    <td className="font-mono text-xs font-semibold tabular-nums">
                      {adj.newPeriodEnd.toISOString().slice(0, 10)}
                    </td>
                    <td className="text-xs">{adj.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Immutable subscription periods ({periods.length})
        </h2>
        {periods.length === 0 ? (
          <div className="rounded-lg p-5 text-sm" style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}>
            No active billing period has been posted yet. Record full payment on
            the linked sale to activate period #1.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Subscription period history">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Period #</th>
                  <th scope="col">Start (UTC)</th>
                  <th scope="col">End (UTC)</th>
                  <th scope="col">Price snapshot</th>
                  <th scope="col">FX rate</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="font-mono text-xs tabular-nums">
                      #{p.periodNumber}
                    </th>
                    <td className="font-mono text-xs tabular-nums">
                      {p.startsAt.toISOString().slice(0, 10)}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {p.endsAt.toISOString().slice(0, 10)}
                    </td>
                    <td className="font-mono text-xs font-semibold tabular-nums">
                      {formatMoneyDisplay(p.priceMinor, p.currency)}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {p.exchangeRateToBase}
                    </td>
                    <td><StatusBadge status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Renewal event history ({renewals.length})
        </h2>
        {renewals.length === 0 ? (
          <div className="rounded-lg p-5 text-sm" style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}>
            No renewal events recorded yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Renewal event history">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Target period</th>
                  <th scope="col">Trigger</th>
                  <th scope="col">Due date</th>
                  <th scope="col">Expected amount</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {renewals.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs tabular-nums">#{r.targetPeriodNumber}</td>
                    <td className="text-xs">{r.triggerSource.replace(/_/g, " ")}</td>
                    <td className="font-mono text-xs tabular-nums">{r.dueAt.toISOString().slice(0, 10)}</td>
                    <td className="font-mono text-xs tabular-nums">{formatMoneyDisplay(r.expectedAmountMinor, r.currency)}</td>
                    <td><StatusBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
