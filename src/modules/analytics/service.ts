import { eq } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import {
  digitalAccounts,
  inventoryItems,
  type OrganizationRole,
  payments,
  purchaseOrders,
  refunds,
  renewalEvents,
  sales,
  subscriptions,
} from "@/db/schema";
import { assertRolePermission } from "@/modules/rbac/permissions";

export interface CurrencyFinancialSummary {
  currency: string;
  /** Pre-discount gross sales (sum of sale subtotal_minor, excluding draft/voided). */
  grossSalesBeforeDiscountsMinor: bigint;
  discountsMinor: bigint;
  /** Sales after discounts (sum of sale total_minor, excluding draft/voided). */
  grossSalesMinor: bigint;
  cashCollectedMinor: bigint;
  refundsMinor: bigint;
  netCollectedMinor: bigint;
  outstandingReceivableMinor: bigint;
  procurementCostMinor: bigint;
  supplierPaidMinor: bigint;
  supplierPayableMinor: bigint;
  /** Operational cash contribution (netCollected - procurementCost). Not accrual GAAP profit. */
  operationalCashMarginMinor: bigint;
  /** Basis points (10000 = 100.00%) computed strictly with BigInt integer math. */
  marginBasisPoints: number | null;
  hasCostData: boolean;
}

function addToMap(map: Map<string, bigint>, currency: string, delta: bigint) {
  map.set(currency, (map.get(currency) ?? 0n) + delta);
}

export async function getBusinessAnalyticsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { reports: ["read"] });
  const executor = params.executor ?? getDb();

  const [
    orgSales,
    orgPayments,
    orgRefunds,
    orgPos,
    orgSubs,
    orgRenewals,
    orgAccounts,
    orgInventory,
  ] = await Promise.all([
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
        paymentMethod: payments.paymentMethod,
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
    executor
      .select({
        status: purchaseOrders.status,
        currency: purchaseOrders.currency,
        totalMinor: purchaseOrders.totalMinor,
        paidMinor: purchaseOrders.paidMinor,
      })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.organizationId, params.organizationId)),
    executor
      .select({
        status: subscriptions.status,
      })
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, params.organizationId)),
    executor
      .select({
        status: renewalEvents.status,
      })
      .from(renewalEvents)
      .where(eq(renewalEvents.organizationId, params.organizationId)),
    executor
      .select({
        status: digitalAccounts.status,
        seatCapacity: digitalAccounts.seatCapacity,
        occupiedSeats: digitalAccounts.occupiedSeats,
      })
      .from(digitalAccounts)
      .where(eq(digitalAccounts.organizationId, params.organizationId)),
    executor
      .select({
        status: inventoryItems.status,
        quantityOnHand: inventoryItems.quantityOnHand,
      })
      .from(inventoryItems)
      .where(eq(inventoryItems.organizationId, params.organizationId)),
  ]);

  const currencies = new Set<string>();
  const grossBeforeDiscounts = new Map<string, bigint>();
  const grossSales = new Map<string, bigint>();
  const discounts = new Map<string, bigint>();
  const cashCollected = new Map<string, bigint>();
  const refundTotals = new Map<string, bigint>();
  const receivables = new Map<string, bigint>();
  const poCosts = new Map<string, bigint>();
  const poPaid = new Map<string, bigint>();
  const poPayable = new Map<string, bigint>();

  const paymentMethodTotals = new Map<string, bigint>();

  for (const s of orgSales) {
    if (s.status === "draft" || s.status === "voided") continue;
    currencies.add(s.currency);
    // Exclude historical onboarding entries from current-period revenue/discounts
    // while keeping any unpaid opening balance visible in accounts receivable.
    if (s.saleType !== "historical_opening") {
      addToMap(grossBeforeDiscounts, s.currency, s.subtotalMinor);
      addToMap(grossSales, s.currency, s.totalMinor);
      addToMap(discounts, s.currency, s.discountMinor);
    }
    const due = s.totalMinor - s.paidMinor;
    if (due > 0n) addToMap(receivables, s.currency, due);
  }

  for (const p of orgPayments) {
    currencies.add(p.currency);
    addToMap(cashCollected, p.currency, p.amountMinor);
    const methodKey = `${p.currency}::${p.paymentMethod}`;
    addToMap(paymentMethodTotals, methodKey, p.amountMinor);
  }

  for (const r of orgRefunds) {
    if (r.status === "voided") continue;
    currencies.add(r.currency);
    addToMap(refundTotals, r.currency, r.amountMinor);
  }

  for (const po of orgPos) {
    if (po.status === "canceled") continue;
    currencies.add(po.currency);
    addToMap(poCosts, po.currency, po.totalMinor);
    addToMap(poPaid, po.currency, po.paidMinor);
    const owed = po.totalMinor - po.paidMinor;
    if (owed > 0n) addToMap(poPayable, po.currency, owed);
  }

  const byCurrency: CurrencyFinancialSummary[] = Array.from(currencies)
    .sort()
    .map((currency) => {
      const collected = cashCollected.get(currency) ?? 0n;
      const refunded = refundTotals.get(currency) ?? 0n;
      const netCollected = collected - refunded;
      const cost = poCosts.get(currency) ?? 0n;
      const margin = netCollected - cost;
      const hasCostData = cost > 0n;
      const marginBps =
        hasCostData && netCollected > 0n
          ? Number((margin * 10000n) / netCollected)
          : null;

      return {
        currency,
        grossSalesBeforeDiscountsMinor: grossBeforeDiscounts.get(currency) ?? 0n,
        discountsMinor: discounts.get(currency) ?? 0n,
        grossSalesMinor: grossSales.get(currency) ?? 0n,
        cashCollectedMinor: collected,
        refundsMinor: refunded,
        netCollectedMinor: netCollected,
        outstandingReceivableMinor: receivables.get(currency) ?? 0n,
        procurementCostMinor: cost,
        supplierPaidMinor: poPaid.get(currency) ?? 0n,
        supplierPayableMinor: poPayable.get(currency) ?? 0n,
        operationalCashMarginMinor: margin,
        marginBasisPoints: marginBps,
        hasCostData,
      };
    });

  // Subscription Performance (deduplicated per subscription row)
  const subCounts = {
    total: orgSubs.length,
    active: 0,
    pending_payment: 0,
    past_due: 0,
    expired: 0,
    paused: 0,
    canceled: 0,
    draft: 0,
  };
  for (const sub of orgSubs) {
    if (sub.status in subCounts) {
      subCounts[sub.status as keyof typeof subCounts] += 1;
    }
  }

  const completedRenewals = orgRenewals.filter(
    (r) => r.status === "completed" || r.status === "paid",
  ).length;
  const lapsedRenewals = orgRenewals.filter((r) => r.status === "lapsed").length;
  const decidedRenewals = completedRenewals + lapsedRenewals;
  const renewalSuccessRatePct =
    decidedRenewals > 0
      ? Math.round((completedRenewals / decidedRenewals) * 100)
      : null;

  // Resource & Inventory totals
  const digitalAccountStats = {
    totalAccounts: orgAccounts.length,
    totalSeats: orgAccounts.reduce((acc, a) => acc + a.seatCapacity, 0),
    occupiedSeats: orgAccounts.reduce((acc, a) => acc + a.occupiedSeats, 0),
    availableSeats: orgAccounts.reduce(
      (acc, a) => acc + Math.max(0, a.seatCapacity - a.occupiedSeats),
      0,
    ),
    fullyAllocatedCount: orgAccounts.filter(
      (a) => a.status === "fully_allocated",
    ).length,
  };

  const inventoryStats = {
    totalItems: orgInventory.length,
    totalUnitsOnHand: orgInventory.reduce(
      (acc, i) => acc + i.quantityOnHand,
      0,
    ),
    lowStockCount: orgInventory.filter((i) => i.status === "low_stock").length,
    outOfStockCount: orgInventory.filter((i) => i.status === "out_of_stock")
      .length,
  };

  return {
    byCurrency,
    subscriptionMetrics: {
      ...subCounts,
      completedRenewals,
      lapsedRenewals,
      renewalSuccessRatePct,
    },
    digitalAccountStats,
    inventoryStats,
    paymentMethodBreakdown: Array.from(paymentMethodTotals.entries()).map(
      ([key, amountMinor]) => {
        const [currency, method] = key.split("::") as [string, string];
        return { currency, method, amountMinor };
      },
    ),
  };
}
