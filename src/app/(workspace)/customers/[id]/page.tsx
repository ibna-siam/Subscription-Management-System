import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatMoneyDisplay } from "@/modules/currency";
import { getCustomerDetailForTenant } from "@/modules/customers/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { CustomerDetailActions } from "./customer-detail-client";

export const metadata: Metadata = {
  title: "Customer Details",
};

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { customers: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const { id } = await params;
  let data;
  try {
    data = await getCustomerDetailForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      customerId: id,
    });
  } catch {
    notFound();
  }

  const { customer, history } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/customers"
            className="text-xs font-medium underline-offset-2 hover:underline"
            style={{ color: "var(--accent-blue)" }}
          >
            Back to customers
          </Link>
          <h1 className="m-0 mt-1 text-2xl font-semibold">
            {customer.displayName}
          </h1>
          <p className="m-0 mt-0.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            <span className="font-mono">{customer.customerCode}</span>
            {customer.companyName ? `, ${customer.companyName}` : ""}
          </p>
        </div>
        <StatusBadge status={customer.status} />
      </div>

      <CustomerDetailActions
        organizationId={ctx.organization.id}
        customerId={customer.id}
        isArchived={customer.isArchived}
        canUpdate={hasRolePermission(ctx.membership.role, {
          customers: ["update"],
        })}
        canArchive={hasRolePermission(ctx.membership.role, {
          customers: ["archive"],
        })}
      />

      <section
        className="grid gap-4 rounded-lg p-5 sm:grid-cols-2 lg:grid-cols-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Email
          </p>
          <p className="m-0 mt-1 text-sm font-medium">{customer.email ?? "—"}</p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Phone
          </p>
          <p className="m-0 mt-1 text-sm font-medium tabular-nums">
            {customer.phone ?? "—"}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Telegram
          </p>
          <p className="m-0 mt-1 text-sm font-medium">
            {customer.telegramChatId ? "Linked" : "Not linked"}
          </p>
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Subscriptions / Sales
          </p>
          <p className="m-0 mt-1 text-sm font-semibold tabular-nums">
            {history.subscriptions.length} subs, {history.sales.length} sales
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Subscription history ({history.subscriptions.length})
        </h2>
        {history.subscriptions.length === 0 ? (
          <div
            className="rounded-lg p-6 text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No subscriptions recorded for this customer yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Customer subscriptions">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">ID</th>
                  <th scope="col">Status</th>
                  <th scope="col">Period end</th>
                  <th scope="col">Price</th>
                </tr>
              </thead>
              <tbody>
                {history.subscriptions.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      <Link href={`/subscriptions/${sub.id}`} className="font-mono text-xs underline-offset-2 hover:underline" style={{ color: "var(--accent-blue)" }}>
                        {sub.id.slice(0, 8)}
                      </Link>
                    </td>
                    <td><StatusBadge status={sub.status} /></td>
                    <td className="font-mono text-xs tabular-nums">
                      {sub.currentPeriodEnd?.toISOString().slice(0, 10) ?? "—"}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(sub.priceMinor, sub.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Sales & transactions ({history.sales.length})
        </h2>
        {history.sales.length === 0 ? (
          <div
            className="rounded-lg p-6 text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No sales recorded for this customer yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Customer sales">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Sale #</th>
                  <th scope="col">Status</th>
                  <th scope="col">Total</th>
                  <th scope="col">Paid</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {history.sales.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/sales/${s.id}`} className="font-mono text-xs font-semibold underline-offset-2 hover:underline" style={{ color: "var(--accent-blue)" }}>
                        {s.saleNumber}
                      </Link>
                    </td>
                    <td><StatusBadge status={s.status} /></td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(s.totalMinor, s.currency)}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(s.paidMinor, s.currency)}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {s.createdAt.toISOString().slice(0, 10)}
                    </td>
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
