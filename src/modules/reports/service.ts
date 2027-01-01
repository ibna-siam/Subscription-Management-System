import { and, count, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import {
  customers,
  notifications,
  payments,
  plans,
  products,
  refunds,
  renewalEvents,
  sales,
  subscriptions,
  type OrganizationRole,
} from "@/db/schema";
import { formatMinorUnitsToMajorString } from "@/modules/currency";
import { assertRolePermission } from "@/modules/rbac/permissions";
import { buildCsvDocument } from "./csv";

export type CurrencyTotalMap = Record<string, bigint>;

function addCurrencyAmount(map: CurrencyTotalMap, currency: string, minor: bigint) {
  map[currency] = (map[currency] ?? 0n) + minor;
}

function serializeCurrencyMap(map: CurrencyTotalMap) {
  return Object.entries(map)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, totalMinor]) => ({
      currency,
      totalMinor,
      majorString: formatMinorUnitsToMajorString(totalMinor, currency),
    }));
}

export async function getOperationalDashboardData(params: {
  organizationId: string;
  executor?: DbExecutor;
}) {
  const executor = params.executor ?? getDb();
  const now = new Date();
  const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    allSubs,
    customerCountRow,
    openSales,
    recentPayments,
    recentRenewals,
    notificationCounts,
  ] = await Promise.all([
    executor
      .select({
        sub: subscriptions,
        customerName: customers.displayName,
        productName: products.name,
        planName: plans.name,
      })
      .from(subscriptions)
      .innerJoin(customers, eq(subscriptions.customerId, customers.id))
      .innerJoin(products, eq(subscriptions.productId, products.id))
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(eq(subscriptions.organizationId, params.organizationId)),
    executor
      .select({ value: count() })
      .from(customers)
      .where(
        and(
          eq(customers.organizationId, params.organizationId),
          eq(customers.isArchived, false),
        ),
      ),
    executor
      .select()
      .from(sales)
      .where(
        and(
          eq(sales.organizationId, params.organizationId),
          inArray(sales.status, ["open", "partially_paid"]),
        ),
      ),
    executor
      .select({
        payment: payments,
        customerName: customers.displayName,
        saleNumber: sales.saleNumber,
      })
      .from(payments)
      .innerJoin(customers, eq(payments.customerId, customers.id))
      .innerJoin(sales, eq(payments.saleId, sales.id))
      .where(eq(payments.organizationId, params.organizationId))
      .orderBy(desc(payments.paidAt))
      .limit(6),
    executor
      .select({
        event: renewalEvents,
        customerName: customers.displayName,
        productName: products.name,
        planName: plans.name,
      })
      .from(renewalEvents)
      .innerJoin(subscriptions, eq(renewalEvents.subscriptionId, subscriptions.id))
      .innerJoin(customers, eq(subscriptions.customerId, customers.id))
      .innerJoin(products, eq(subscriptions.productId, products.id))
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(eq(renewalEvents.organizationId, params.organizationId))
      .orderBy(desc(renewalEvents.createdAt))
      .limit(6),
    executor
      .select({
        status: notifications.status,
        value: count(),
      })
      .from(notifications)
      .where(eq(notifications.organizationId, params.organizationId))
      .groupBy(notifications.status),
  ]);

  let activeCount = 0;
  let expiringSoonCount = 0;
  let expiredCount = 0;
  let pastDueCount = 0;
  let pendingPaymentCount = 0;
  const urgentRenewals: typeof allSubs = [];

  for (const row of allSubs) {
    const s = row.sub;
    if (s.status === "active") {
      activeCount += 1;
      if (
        s.currentPeriodEnd &&
        s.currentPeriodEnd.getTime() >= now.getTime() &&
        s.currentPeriodEnd.getTime() <= sevenDaysAhead.getTime()
      ) {
        expiringSoonCount += 1;
        urgentRenewals.push(row);
      }
    } else if (s.status === "past_due") {
      pastDueCount += 1;
      urgentRenewals.push(row);
    } else if (s.status === "expired") {
      expiredCount += 1;
    } else if (s.status === "pending_payment") {
      pendingPaymentCount += 1;
    }
  }

  urgentRenewals.sort((a, b) => {
    const at = a.sub.currentPeriodEnd?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const bt = b.sub.currentPeriodEnd?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return at - bt;
  });

  // Strictly currency-separated pending balance totals
  const pendingByCurrency: CurrencyTotalMap = {};
  for (const s of openSales) {
    const remaining = s.totalMinor - s.paidMinor;
    if (remaining > 0n) {
      addCurrencyAmount(pendingByCurrency, s.currency, remaining);
    }
  }

  const deliveryStats = {
    sent: 0,
    delivered: 0,
    queued: 0,
    failed: 0,
  };
  for (const row of notificationCounts) {
    const n = Number(row.value);
    if (row.status === "delivered") deliveryStats.delivered += n;
    else if (row.status === "sent") deliveryStats.sent += n;
    else if (row.status === "queued" || row.status === "retry_scheduled" || row.status === "processing") {
      deliveryStats.queued += n;
    } else if (
      row.status === "failed_permanent" ||
      row.status === "dead_letter" ||
      row.status === "bounced" ||
      row.status === "complained"
    ) {
      deliveryStats.failed += n;
    }
  }

  return {
    activeCount,
    expiringSoonCount,
    expiredCount,
    pastDueCount,
    pendingPaymentCount,
    totalCustomers: Number(customerCountRow[0]?.value ?? 0),
    pendingBalancesByCurrency: serializeCurrencyMap(pendingByCurrency),
    urgentRenewals: urgentRenewals.slice(0, 8),
    recentPayments,
    recentRenewals,
    deliveryStats,
  };
}

export async function getCurrencyWiseFinancialSummary(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { reports: ["read"] });
  const executor = params.executor ?? getDb();

  const [allSales, allPayments, allRefunds] = await Promise.all([
    executor
      .select()
      .from(sales)
      .where(eq(sales.organizationId, params.organizationId)),
    executor
      .select()
      .from(payments)
      .where(eq(payments.organizationId, params.organizationId)),
    executor
      .select()
      .from(refunds)
      .where(eq(refunds.organizationId, params.organizationId)),
  ]);

  const grossSales: CurrencyTotalMap = {};
  const collected: CurrencyTotalMap = {};
  const refunded: CurrencyTotalMap = {};
  const outstanding: CurrencyTotalMap = {};

  for (const s of allSales) {
    if (s.status === "draft" || s.status === "voided") continue;
    addCurrencyAmount(grossSales, s.currency, s.totalMinor);
    const bal = s.totalMinor - s.paidMinor;
    if (bal > 0n) addCurrencyAmount(outstanding, s.currency, bal);
  }
  for (const p of allPayments) {
    addCurrencyAmount(collected, p.currency, p.amountMinor);
  }
  for (const r of allRefunds) {
    if (r.status === "voided") continue;
    addCurrencyAmount(refunded, r.currency, r.amountMinor);
  }

  const currencies = Array.from(
    new Set([
      ...Object.keys(grossSales),
      ...Object.keys(collected),
      ...Object.keys(refunded),
      ...Object.keys(outstanding),
    ]),
  ).sort();

  return currencies.map((currency) => {
    const gross = grossSales[currency] ?? 0n;
    const paid = collected[currency] ?? 0n;
    const ref = refunded[currency] ?? 0n;
    const out = outstanding[currency] ?? 0n;
    const net = paid - ref;
    return {
      currency,
      grossSalesMinor: gross,
      collectedMinor: paid,
      refundedMinor: ref,
      netCollectedMinor: net,
      outstandingMinor: out,
    };
  });
}

export async function generateReportCsv(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  reportType: string;
  executor?: DbExecutor;
}): Promise<{ filename: string; csv: string }> {
  assertRolePermission(params.actorRole, { reports: ["export"] });
  const executor = params.executor ?? getDb();
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (params.reportType === "subscriptions" || params.reportType === "expired" || params.reportType === "upcoming") {
    const now = new Date();
    const soon = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const conds = [eq(subscriptions.organizationId, params.organizationId)];
    if (params.reportType === "expired") {
      conds.push(eq(subscriptions.status, "expired"));
    } else if (params.reportType === "upcoming") {
      conds.push(eq(subscriptions.status, "active"));
      conds.push(gte(subscriptions.currentPeriodEnd, now));
      conds.push(lte(subscriptions.currentPeriodEnd, soon));
    }

    const rows = await executor
      .select({
        sub: subscriptions,
        customerName: customers.displayName,
        productName: products.name,
        planName: plans.name,
      })
      .from(subscriptions)
      .innerJoin(customers, eq(subscriptions.customerId, customers.id))
      .innerJoin(products, eq(subscriptions.productId, products.id))
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(and(...conds))
      .orderBy(desc(subscriptions.createdAt));

    const csv = buildCsvDocument(
      [
        "Subscription ID",
        "Customer",
        "Product",
        "Plan",
        "Status",
        "Renewal Mode",
        "Currency",
        "Price",
        "Period Start",
        "Period End",
      ],
      rows.map((r) => [
        r.sub.id,
        r.customerName,
        r.productName,
        r.planName,
        r.sub.status,
        r.sub.renewalMode,
        r.sub.currency,
        formatMinorUnitsToMajorString(r.sub.priceMinor, r.sub.currency),
        r.sub.currentPeriodStart?.toISOString().slice(0, 10) ?? "",
        r.sub.currentPeriodEnd?.toISOString().slice(0, 10) ?? "",
      ]),
    );
    return { filename: `${params.reportType}-report-${dateStamp}.csv`, csv };
  }

  if (params.reportType === "payments") {
    const rows = await executor
      .select({
        payment: payments,
        customerName: customers.displayName,
        saleNumber: sales.saleNumber,
      })
      .from(payments)
      .innerJoin(customers, eq(payments.customerId, customers.id))
      .innerJoin(sales, eq(payments.saleId, sales.id))
      .where(eq(payments.organizationId, params.organizationId))
      .orderBy(desc(payments.paidAt));

    const csv = buildCsvDocument(
      [
        "Payment ID",
        "Paid At",
        "Sale Number",
        "Customer",
        "Method",
        "Reference",
        "Status",
        "Currency",
        "Amount",
        "Base Currency",
        "FX Rate Snapshot",
        "Base Amount",
      ],
      rows.map((r) => [
        r.payment.id,
        r.payment.paidAt.toISOString(),
        r.saleNumber,
        r.customerName,
        r.payment.paymentMethod,
        r.payment.paymentReference ?? "",
        r.payment.status,
        r.payment.currency,
        formatMinorUnitsToMajorString(r.payment.amountMinor, r.payment.currency),
        r.payment.baseCurrencySnapshot,
        r.payment.exchangeRateToBase,
        formatMinorUnitsToMajorString(
          r.payment.amountBaseMinor,
          r.payment.baseCurrencySnapshot,
        ),
      ]),
    );
    return { filename: `payments-report-${dateStamp}.csv`, csv };
  }

  if (params.reportType === "refunds") {
    const rows = await executor
      .select({
        refund: refunds,
        saleNumber: sales.saleNumber,
      })
      .from(refunds)
      .innerJoin(sales, eq(refunds.saleId, sales.id))
      .where(eq(refunds.organizationId, params.organizationId))
      .orderBy(desc(refunds.refundedAt));

    const csv = buildCsvDocument(
      ["Refund ID", "Refunded At", "Sale Number", "Status", "Currency", "Amount", "Reason"],
      rows.map((r) => [
        r.refund.id,
        r.refund.refundedAt.toISOString(),
        r.saleNumber,
        r.refund.status,
        r.refund.currency,
        formatMinorUnitsToMajorString(r.refund.amountMinor, r.refund.currency),
        r.refund.reason,
      ]),
    );
    return { filename: `refunds-report-${dateStamp}.csv`, csv };
  }

  // Default: currency-wise financial summary
  const summary = await getCurrencyWiseFinancialSummary({
    organizationId: params.organizationId,
    actorRole: params.actorRole,
    executor,
  });
  const csv = buildCsvDocument(
    ["Currency", "Gross Sales", "Collected", "Refunded", "Net Collected", "Outstanding"],
    summary.map((s) => [
      s.currency,
      formatMinorUnitsToMajorString(s.grossSalesMinor, s.currency),
      formatMinorUnitsToMajorString(s.collectedMinor, s.currency),
      formatMinorUnitsToMajorString(s.refundedMinor, s.currency),
      formatMinorUnitsToMajorString(s.netCollectedMinor, s.currency),
      formatMinorUnitsToMajorString(s.outstandingMinor, s.currency),
    ]),
  );
  return { filename: `currency-summary-${dateStamp}.csv`, csv };
}
