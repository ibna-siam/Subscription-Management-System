import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { getCurrencyWiseFinancialSummary } from "@/modules/reports/service";

export const metadata: Metadata = {
  title: "Reports & Exports",
};

const EXPORT_OPTIONS = [
  { type: "currency-summary", label: "Currency-wise financial summary (CSV)" },
  { type: "subscriptions", label: "All subscriptions report (CSV)" },
  { type: "upcoming", label: "Upcoming renewals (30d) (CSV)" },
  { type: "expired", label: "Expired subscriptions report (CSV)" },
  { type: "payments", label: "Payments ledger report (CSV)" },
  { type: "refunds", label: "Refunds report (CSV)" },
] as const;

export default async function ReportsPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { reports: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const canExport = hasRolePermission(ctx.membership.role, {
    reports: ["export"],
  });
  const summary = await getCurrencyWiseFinancialSummary({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Reports & exports</h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Financial summaries strictly separate currencies. USD, BDT, and other
          currencies are never summed together.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="m-0 text-base font-semibold">
          Currency-wise financial summary
        </h2>
        {summary.length === 0 ? (
          <div className="rounded-lg p-8 text-center text-sm" style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}>
            No posted financial transactions exist yet.
          </div>
        ) : (
          <div className="table-scroll-region" tabIndex={0} role="region" aria-label="Currency-wise financial summary">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Currency</th>
                  <th scope="col">Gross sales</th>
                  <th scope="col">Discounts</th>
                  <th scope="col">After discounts</th>
                  <th scope="col">Collected cash</th>
                  <th scope="col">Refunds</th>
                  <th scope="col">Net collected</th>
                  <th scope="col">Receivables</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((row) => (
                  <tr key={row.currency}>
                    <th scope="row" className="font-mono text-xs font-semibold">
                      {row.currency}
                    </th>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.grossSalesBeforeDiscountsMinor, row.currency, {
                        includeCode: false,
                      })}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.discountsMinor, row.currency, {
                        includeCode: false,
                      })}
                    </td>
                    <td className="font-mono text-xs font-semibold tabular-nums">
                      {formatMoneyDisplay(row.grossSalesMinor, row.currency, {
                        includeCode: false,
                      })}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.collectedMinor, row.currency, {
                        includeCode: false,
                      })}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.refundedMinor, row.currency, {
                        includeCode: false,
                      })}
                    </td>
                    <td className="font-mono text-xs font-semibold tabular-nums">
                      {formatMoneyDisplay(row.netCollectedMinor, row.currency, {
                        includeCode: false,
                      })}
                    </td>
                    <td className="font-mono text-xs tabular-nums">
                      {formatMoneyDisplay(row.outstandingMinor, row.currency, {
                        includeCode: false,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canExport ? (
        <section
          className="rounded-lg p-5"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <h2 className="m-0 text-base font-semibold">Download CSV exports</h2>
          <ul className="m-0 mt-3 grid gap-2.5 list-none p-0 sm:grid-cols-2" role="list">
            {EXPORT_OPTIONS.map((opt) => (
              <li key={opt.type}>
                <a
                  href={`/api/reports/export?type=${opt.type}`}
                  className="btn-secondary w-full justify-start text-sm"
                >
                  {opt.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
