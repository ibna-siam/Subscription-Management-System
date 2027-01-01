import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listRenewalQueueForTenant } from "@/modules/subscriptions/service";

export const metadata: Metadata = {
  title: "Renewal Calendar",
};

export default async function RenewalCalendarPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { renewals: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const rows = await listRenewalQueueForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  const groupedByDate = new Map<
    string,
    Array<(typeof rows)[number]>
  >();
  for (const r of rows) {
    const key = r.subscription.currentPeriodEnd?.toISOString().slice(0, 10);
    if (!key) continue;
    const list = groupedByDate.get(key) ?? [];
    list.push(r);
    groupedByDate.set(key, list);
  }
  const sortedDates = Array.from(groupedByDate.entries()).sort(([a], [b]) =>
    a.localeCompare(b),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-semibold">Renewal calendar</h1>
          <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Upcoming renewal workload grouped by calendar date.
          </p>
        </div>
        <Link href="/renewals" className="btn-secondary text-sm">
          Queue view
        </Link>
      </div>

      {sortedDates.length === 0 ? (
        <div className="rounded-lg p-8 text-center text-sm" style={{ backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}>
          No scheduled renewals on the calendar yet.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sortedDates.map(([dateKey, items]) => (
            <section
              key={dateKey}
              className="rounded-lg p-4"
              style={{
                backgroundColor: "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
                boxShadow: "var(--surface-shadow)",
              }}
            >
              <h2 className="m-0 font-mono text-sm font-semibold tabular-nums">
                {dateKey}
              </h2>
              <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                {items.length} renewal{items.length === 1 ? "" : "s"}
              </p>
              <ul className="m-0 mt-3 list-none space-y-2 p-0 text-xs" role="list">
                {items.map((item) => (
                  <li key={item.subscription.id}>
                    <Link
                      href={`/subscriptions/${item.subscription.id}`}
                      className="font-medium hover:underline"
                      style={{ color: "var(--accent-blue)" }}
                    >
                      {item.customerName}
                    </Link>{" "}
                    — {item.productName}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
