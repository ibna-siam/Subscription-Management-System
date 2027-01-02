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
  const canCreateSale = hasRolePermission(ctx.membership.role, {
    sales: ["create"],
  });

  const activeSubs = history.subscriptions.filter((s) =>
    ["active", "pending_payment", "past_due"].includes(s.status),
  );
  const previousSubs = history.subscriptions.filter(
    (s) => !["active", "pending_payment", "past_due"].includes(s.status),
  );

  const outstandingByCurrency = new Map<string, bigint>();
  for (const s of history.sales) {
    if (s.status === "draft" || s.status === "voided") continue;
    const due = s.totalMinor - s.paidMinor;
    if (due > 0n) {
      outstandingByCurrency.set(
        s.currency,
        (outstandingByCurrency.get(s.currency) ?? 0n) + due,
      );
    }
  }
  const outstandingRows = Array.from(outstandingByCurrency.entries()).sort(
    ([a], [b]) => a.localeCompare(b),
  );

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
        <div className="flex flex-wrap items-center gap-2.5">
          {canCreateSale && !customer.isArchived ? (
            <Link
              href={`/sales/new?customerId=${customer.id}`}
              className="btn-primary text-sm"
            >
              Create sale
            </Link>
          ) : null}
          <StatusBadge status={customer.status} />
        </div>
      </div>

      <CustomerDetailActions
        organizationId={ctx.organization.id}
        customerId={customer.id}
        isArchived={customer.isArchived}
        initialValues={{
          displayName: customer.displayName,
          companyName: customer.companyName ?? "",
          email: customer.email ?? "",
          phone: customer.phone ?? "",
          address: customer.address ?? "",
          billingCurrency: customer.billingCurrency ?? ctx.organization.baseCurrency,
          timezone: customer.timezone ?? ctx.organization.timezone,
          telegramUsername: customer.telegramUsername ?? "",
          notes: customer.notes ?? "",
        }}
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
            Outstanding balance
          </p>
          {outstandingRows.length === 0 ? (
            <p className="m-0 mt-1 text-sm font-semibold tabular-nums">
              {formatMoneyDisplay(0n, ctx.organization.baseCurrency)}
            </p>
          ) : (
            <div className="mt-1 space-y-0.5 text-sm font-semibold tabular-nums" style={{ color: "var(--status-warn-fg)" }}>
              {outstandingRows.map(([cur, amt]) => (
                <p key={cur} className="m-0 font-mono">
                  {formatMoneyDisplay(amt, cur)}
                </p>
              ))}
            </div>
          )}
        </div>
        <div>
          <p className="m-0 text-xs" style={{ color: "var(--text-muted)" }}>
            Subscriptions / Sales
          </p>
          <p className="m-0 mt-1 text-sm font-semibold tabular-nums">
            {activeSubs.length} active, {history.sales.length} sales,{" "}
            {history.payments.length} payments
          </p>
        </div>
      </section>

      {customer.notes ? (
        <section className="surface-card-soft px-4 py-3 text-sm">
          <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            Notes:{" "}
          </span>
          <span style={{ color: "var(--text-secondary)" }}>{customer.notes}</span>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Active &amp; pending subscriptions ({activeSubs.length})
        </h2>
        {activeSubs.length === 0 ? (
          <div
            className="rounded-lg p-6 text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No active subscriptions for this customer right now.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Active customer subscriptions">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Product &amp; plan</th>
                  <th scope="col">Status</th>
                  <th scope="col">Period end</th>
                  <th scope="col">Price</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {activeSubs.map((sub) => (
                  <tr key={sub.id}>
                    <th scope="row" className="font-normal">
                      <Link href={`/subscriptions/${sub.id}`} className="font-semibold text-sm underline-offset-2 hover:underline" style={{ color: "var(--accent-blue)" }}>
                        {sub.productName}
                      </Link>
                      <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                        {sub.planName}
                      </span>
                    </th>
                    <td><StatusBadge status={sub.status} /></td>
                    <td className="font-mono text-xs tabular-nums">
                      {sub.currentPeriodEnd?.toISOString().slice(0, 10) ?? "—"}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(sub.priceMinor, sub.currency)}
                    </td>
                    <td>
                      <Link
                        href={`/subscriptions/${sub.id}`}
                        className="text-xs font-semibold hover:underline"
                        style={{ color: "var(--accent-blue)" }}
                      >
                        {sub.status === "active" || sub.status === "past_due"
                          ? "Manage / Renew"
                          : "View"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {previousSubs.length > 0 ? (
        <section className="space-y-3">
          <h2 className="m-0 text-base font-semibold">
            Previous subscriptions ({previousSubs.length})
          </h2>
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Previous customer subscriptions">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Product &amp; plan</th>
                  <th scope="col">Status</th>
                  <th scope="col">Period end</th>
                  <th scope="col">Price</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {previousSubs.map((sub) => (
                  <tr key={sub.id}>
                    <th scope="row" className="font-normal">
                      <Link href={`/subscriptions/${sub.id}`} className="font-semibold text-sm underline-offset-2 hover:underline" style={{ color: "var(--accent-blue)" }}>
                        {sub.productName}
                      </Link>
                      <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                        {sub.planName}
                      </span>
                    </th>
                    <td><StatusBadge status={sub.status} /></td>
                    <td className="font-mono text-xs tabular-nums">
                      {sub.currentPeriodEnd?.toISOString().slice(0, 10) ?? "—"}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(sub.priceMinor, sub.currency)}
                    </td>
                    <td>
                      <Link
                        href={`/subscriptions/${sub.id}`}
                        className="text-xs font-semibold hover:underline"
                        style={{ color: "var(--accent-blue)" }}
                      >
                        {sub.status === "expired" ? "Renew" : "View"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Sales history ({history.sales.length})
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

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Payment history ({history.payments.length})
        </h2>
        {history.payments.length === 0 ? (
          <div
            className="rounded-lg p-6 text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No payments recorded for this customer yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Customer payments">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Method</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {history.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono text-xs tabular-nums">
                      {p.paidAt.toISOString().slice(0, 10)}
                    </td>
                    <td className="text-xs capitalize">
                      {p.paymentMethod.replace(/_/g, " ")}
                    </td>
                    <td className="font-mono text-xs">
                      {p.paymentReference ?? "—"}
                    </td>
                    <td className="font-mono text-xs font-semibold tabular-nums">
                      {formatMoneyDisplay(p.amountMinor, p.currency)}
                    </td>
                    <td><StatusBadge status={p.status} /></td>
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
