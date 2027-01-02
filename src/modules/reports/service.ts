import { and, asc, count, desc, eq, gte, inArray, lte, ne, or, sql } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import {
  customers,
  digitalAccounts,
  inventoryItems,
  notifications,
  payments,
  plans,
  products,
  purchaseOrders,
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
  includeRecentRenewals?: boolean;
  executor?: DbExecutor;
}) {
  const executor = params.executor ?? getDb();
  const now = new Date();
  const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const includeRecentRenewals = params.includeRecentRenewals ?? true;

  const [
    subStatusRows,
    expiringSoonRow,
    urgentRenewalRows,
    customerCountRow,
    pendingBalanceRows,
    recentPayments,
    recentRenewals,
    notificationCounts,
    lowStockCountRow,
    fullAccountsCountRow,
    unpaidPoCountRow,
  ] = await Promise.all([
    executor
      .select({
        status: subscriptions.status,
        value: count(),
      })
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, params.organizationId))
      .groupBy(subscriptions.status),
    executor
      .select({ value: count() })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.organizationId, params.organizationId),
          eq(subscriptions.status, "active"),
          gte(subscriptions.currentPeriodEnd, now),
          lte(subscriptions.currentPeriodEnd, sevenDaysAhead),
        ),
      ),
    executor
      .select({
        sub: {
          id: subscriptions.id,
          status: subscriptions.status,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
          priceMinor: subscriptions.priceMinor,
          currency: subscriptions.currency,
        },
        customerName: customers.displayName,
        productName: products.name,
        planName: plans.name,
      })
      .from(subscriptions)
      .innerJoin(customers, eq(subscriptions.customerId, customers.id))
      .innerJoin(products, eq(subscriptions.productId, products.id))
      .innerJoin(plans, eq(subscriptions.planId, plans.id))
      .where(
        and(
          eq(subscriptions.organizationId, params.organizationId),
          or(
            eq(subscriptions.status, "past_due"),
            and(
              eq(subscriptions.status, "active"),
              gte(subscriptions.currentPeriodEnd, now),
              lte(subscriptions.currentPeriodEnd, sevenDaysAhead),
            ),
          ),
        ),
      )
      .orderBy(asc(subscriptions.currentPeriodEnd))
      .limit(8),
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
      .select({
        currency: sales.currency,
        remainingMinor: sql<string>`COALESCE(SUM(${sales.totalMinor} - ${sales.paidMinor}), 0)::text`,
      })
      .from(sales)
      .where(
        and(
          eq(sales.organizationId, params.organizationId),
          inArray(sales.status, ["open", "partially_paid"]),
          sql`${sales.totalMinor} > ${sales.paidMinor}`,
        ),
      )
      .groupBy(sales.currency),
    executor
      .select({
        payment: {
          id: payments.id,
          saleId: payments.saleId,
          paymentMethod: payments.paymentMethod,
          amountMinor: payments.amountMinor,
          currency: payments.currency,
          status: payments.status,
          paidAt: payments.paidAt,
        },
        customerName: customers.displayName,
        saleNumber: sales.saleNumber,
      })
      .from(payments)
      .innerJoin(customers, eq(payments.customerId, customers.id))
      .innerJoin(sales, eq(payments.saleId, sales.id))
      .where(eq(payments.organizationId, params.organizationId))
      .orderBy(desc(payments.paidAt))
      .limit(6),
    includeRecentRenewals
      ? executor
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
          .limit(6)
      : Promise.resolve([]),
    executor
      .select({
        status: notifications.status,
        value: count(),
      })
      .from(notifications)
      .where(eq(notifications.organizationId, params.organizationId))
      .groupBy(notifications.status),
    executor
      .select({ value: count() })
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.organizationId, params.organizationId),
          inArray(inventoryItems.status, ["low_stock", "out_of_stock"]),
        ),
      ),
    executor
      .select({ value: count() })
      .from(digitalAccounts)
      .where(
        and(
          eq(digitalAccounts.organizationId, params.organizationId),
          eq(digitalAccounts.status, "fully_allocated"),
        ),
      ),
    executor
      .select({ value: count() })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, params.organizationId),
          ne(purchaseOrders.status, "canceled"),
          sql`${purchaseOrders.totalMinor} > ${purchaseOrders.paidMinor}`,
        ),
      ),
  ]);

  let activeCount = 0;
  let expiredCount = 0;
  let pastDueCount = 0;
  let pendingPaymentCount = 0;

  for (const row of subStatusRows) {
    const n = Number(row.value);
    if (row.status === "active") activeCount = n;
    else if (row.status === "past_due") pastDueCount = n;
    else if (row.status === "expired") expiredCount = n;
    else if (row.status === "pending_payment") pendingPaymentCount = n;
  }

  const expiringSoonCount = Number(expiringSoonRow[0]?.value ?? 0);

  // Strictly currency-separated pending balance totals (aggregated in SQL)
  const pendingByCurrency: CurrencyTotalMap = {};
  for (const row of pendingBalanceRows) {
    const remaining = BigInt(row.remainingMinor || "0");
    if (remaining > 0n) {
      addCurrencyAmount(pendingByCurrency, row.currency, remaining);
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
    urgentRenewals: urgentRenewalRows,
    recentPayments,
    recentRenewals,
    deliveryStats,
    taskCounts: {
      lowStockItems: Number(lowStockCountRow[0]?.value ?? 0),
      fullDigitalAccounts: Number(fullAccountsCountRow[0]?.value ?? 0),
      unpaidPurchaseOrders: Number(unpaidPoCountRow[0]?.value ?? 0),
    },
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
      .select({
        saleType: sales.saleType,
        status: sales.status,
        currency: sales.currency,
        subtotalMinor: sales.subtotalMinor,
        discountMinor: sales.discountMinor,
        totalMinor: sales.totalMinor,
        paidMinor: sales.paidMinor,
      })
      .from(sales)
      .where(eq(sales.organizationId, params.organizationId)),
    executor
      .select({
        currency: payments.currency,
        amountMinor: payments.amountMinor,
      })
      .from(payments)
      .where(eq(payments.organizationId, params.organizationId)),
    executor
      .select({
        status: refunds.status,
        currency: refunds.currency,
        amountMinor: refunds.amountMinor,
      })
      .from(refunds)
      .where(eq(refunds.organizationId, params.organizationId)),
  ]);

  const grossBeforeDiscounts: CurrencyTotalMap = {};
  const discounts: CurrencyTotalMap = {};
  const grossSales: CurrencyTotalMap = {};
  const collected: CurrencyTotalMap = {};
  const refunded: CurrencyTotalMap = {};
  const outstanding: CurrencyTotalMap = {};

  for (const s of allSales) {
    if (s.status === "draft" || s.status === "voided") continue;
    if (s.saleType !== "historical_opening") {
      addCurrencyAmount(grossBeforeDiscounts, s.currency, s.subtotalMinor);
      addCurrencyAmount(discounts, s.currency, s.discountMinor);
      addCurrencyAmount(grossSales, s.currency, s.totalMinor);
    }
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
    const preDiscount = grossBeforeDiscounts[currency] ?? 0n;
    const disc = discounts[currency] ?? 0n;
    const gross = grossSales[currency] ?? 0n;
    const paid = collected[currency] ?? 0n;
    const ref = refunded[currency] ?? 0n;
    const out = outstanding[currency] ?? 0n;
    const net = paid - ref;
    return {
      currency,
      grossSalesBeforeDiscountsMinor: preDiscount,
      discountsMinor: disc,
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
    [
      "Currency",
      "Gross Sales (Before Discounts)",
      "Discounts",
      "Sales After Discounts",
      "Collected Cash",
      "Refunds",
      "Net Collected Cash",
      "Outstanding Receivables",
    ],
    summary.map((s) => [
      s.currency,
      formatMinorUnitsToMajorString(s.grossSalesBeforeDiscountsMinor, s.currency),
      formatMinorUnitsToMajorString(s.discountsMinor, s.currency),
      formatMinorUnitsToMajorString(s.grossSalesMinor, s.currency),
      formatMinorUnitsToMajorString(s.collectedMinor, s.currency),
      formatMinorUnitsToMajorString(s.refundedMinor, s.currency),
      formatMinorUnitsToMajorString(s.netCollectedMinor, s.currency),
      formatMinorUnitsToMajorString(s.outstandingMinor, s.currency),
    ]),
  );
  return { filename: `currency-summary-${dateStamp}.csv`, csv };
}
