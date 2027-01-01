import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AlertBanner } from "@/components/ui/alert-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { getSubscriptionDetailForTenant } from "@/modules/subscriptions/service";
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

  const { subscription, customer, product, plan, periods, renewals } = detail;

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
        <StatusBadge status={subscription.status} />
      </div>

      {subscription.upstreamActionRequired ? (
        <AlertBanner tone="warning" title="Manual upstream provider action required">
          {subscription.upstreamActionNote ??
            "This subscription involves an external vendor account. Confirm vendor term extension manually after payment clears."}
        </AlertBanner>
      ) : null}

      <SubscriptionActionsClient
        organizationId={ctx.organization.id}
        subscriptionId={subscription.id}
        status={subscription.status}
        canPause={hasRolePermission(ctx.membership.role, {
          subscriptions: ["pause"],
        })}
        canResume={hasRolePermission(ctx.membership.role, {
          subscriptions: ["update"],
        })}
        canCancel={hasRolePermission(ctx.membership.role, {
          subscriptions: ["cancel"],
        })}
        canRenew={hasRolePermission(ctx.membership.role, {
          renewals: ["initiate"],
        })}
      />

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
