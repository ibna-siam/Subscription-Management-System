import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { listSupportedCurrencies } from "@/modules/currency";
import { listCustomersForTenant } from "@/modules/customers/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { CreateCustomerForm } from "./customers-client";

export const metadata: Metadata = {
  title: "Customers",
};

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; status?: string; page?: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { customers: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const params = await searchParams;
  const canCreate = hasRolePermission(ctx.membership.role, {
    customers: ["create"],
  });
  const statusFilter =
    params.status === "archived" || params.status === "inactive" || params.status === "all"
      ? params.status
      : "active";

  const result = await listCustomersForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
    search: params.search,
    status: statusFilter,
    includeArchived: statusFilter === "all" || statusFilter === "archived",
    page: Number(params.page ?? 1) || 1,
    pageSize: 25,
  });

  const currencies = listSupportedCurrencies({ includeExtended: true });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Customers</h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Organization-scoped subscriber directory, contact channels, and Telegram
          linking status.
        </p>
      </div>

      {canCreate ? (
        <CreateCustomerForm
          organizationId={ctx.organization.id}
          currencies={currencies}
        />
      ) : null}

      <search>
        <form
          action="/customers"
          method="GET"
          className="grid gap-3 rounded-lg p-4 sm:grid-cols-12 sm:items-end"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex flex-col gap-1 sm:col-span-6">
            <label htmlFor="cust-search" className="text-xs font-medium">
              Search name, company, code, email, or phone
            </label>
            <input
              id="cust-search"
              name="search"
              type="search"
              defaultValue={params.search ?? ""}
              className="field-input"
            />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-3">
            <label htmlFor="cust-status" className="text-xs font-medium">
              Status
            </label>
            <select
              id="cust-status"
              name="status"
              defaultValue={statusFilter}
              className="field-input"
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="all">All</option>
            </select>
          </div>
          <div className="flex items-center gap-2 sm:col-span-3">
            <button type="submit" className="btn-secondary flex-1">
              Filter
            </button>
            {params.search || statusFilter !== "active" ? (
              <Link href="/customers" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent-blue)" }}>
                Reset
              </Link>
            ) : null}
          </div>
        </form>
      </search>

      <section aria-labelledby="customer-table-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="customer-table-heading" className="m-0 text-base font-semibold">
            Directory ({result.total})
          </h2>
          <span className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
            Page {result.page} of {result.totalPages}
          </span>
        </div>

        {result.items.length === 0 ? (
          <div
            className="rounded-lg p-8 text-center text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            No customers match the current filter.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="customers-caption"
            className="table-scroll-region"
          >
            <table className="data-table">
              <caption id="customers-caption" className="visually-hidden">
                Organization customers
              </caption>
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Contact</th>
                  <th scope="col">Currency</th>
                  <th scope="col">Telegram</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((c) => (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap font-mono text-xs">
                      {c.customerCode}
                    </td>
                    <th scope="row" className="font-normal">
                      <Link
                        href={`/customers/${c.id}`}
                        className="font-semibold underline-offset-2 hover:underline"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {c.displayName}
                      </Link>
                      {c.companyName ? (
                        <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                          {c.companyName}
                        </span>
                      ) : null}
                    </th>
                    <td className="text-xs">
                      {c.email ? <span className="block">{c.email}</span> : null}
                      {c.phone ? (
                        <span className="block tabular-nums" style={{ color: "var(--text-muted)" }}>
                          {c.phone}
                        </span>
                      ) : null}
                    </td>
                    <td className="font-mono text-xs">
                      {c.billingCurrency ?? ctx.organization.baseCurrency}
                    </td>
                    <td className="text-xs">
                      {c.telegramChatId ? (
                        <StatusBadge status="active" />
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>Not linked</span>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={c.status} />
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
