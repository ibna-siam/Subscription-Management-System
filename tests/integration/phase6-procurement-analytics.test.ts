import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  digitalAccounts,
  inventoryItems,
  stockMovements,
  user,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { getBusinessAnalyticsForTenant } from "@/modules/analytics/service";
import { createPlan, createProduct } from "@/modules/catalog/service";
import { createCustomer } from "@/modules/customers/service";
import { createInventoryItem } from "@/modules/inventory/service";
import { createOrganizationWithOwner } from "@/modules/organizations/service";
import {
  createPurchaseOrder,
  createSupplier,
  getPurchaseOrderDetailForTenant,
  receivePurchaseOrderItem,
  recordSupplierPayment,
} from "@/modules/procurement/service";
import { createSale, recordPayment } from "@/modules/sales/service";
import { createIsolatedTestDatabase } from "../helpers/pglite-db";

describe("Phase 6 Real-PostgreSQL Procurement & Analytics Suite", () => {
  let harness: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

  beforeAll(async () => {
    harness = await createIsolatedTestDatabase();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("integrates suppliers, POs, Phase 5 receiving, supplier payments, analytics, and tenant isolation", async () => {
    const now = new Date();
    await harness.db.insert(user).values([
      {
        id: "p6_u_a",
        name: "P6 Owner A",
        email: "p6-a@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "p6_u_b",
        name: "P6 Owner B",
        email: "p6-b@test.local",
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const orgA = await createOrganizationWithOwner({
      actorUserId: "p6_u_a",
      correlationId: "req_p6_oa",
      input: {
        name: "Alpha Procurement",
        slug: "alpha-proc-p6",
        baseCurrency: "BDT",
        timezone: "Asia/Dhaka",
      },
    });
    const orgB = await createOrganizationWithOwner({
      actorUserId: "p6_u_b",
      correlationId: "req_p6_ob",
      input: {
        name: "Beta Procurement",
        slug: "beta-proc-p6",
        baseCurrency: "USD",
        timezone: "UTC",
      },
    });

    const prodDigital = await createProduct({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "owner",
      correlationId: "req_p6_pd",
      input: {
        name: "Claude Team Seat",
        productType: "ai_tool",
        fulfillmentMode: "seat_assignment",
      },
    });
    const planDigital = await createPlan({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "owner",
      correlationId: "req_p6_pl",
      input: {
        productId: prodDigital.id,
        name: "Monthly Seat",
        billingInterval: "month",
        intervalCount: 1,
        currency: "BDT",
        priceMajor: "1000.00",
        defaultGracePeriodDays: 2,
        defaultRenewalMode: "manual",
      },
    });
    const prodPhysical = await createProduct({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "owner",
      correlationId: "req_p6_pp",
      input: {
        name: "Access Card",
        productType: "physical_membership",
        fulfillmentMode: "physical_access",
      },
    });
    const invItem = await createInventoryItem({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "manager",
      correlationId: "req_p6_inv",
      input: {
        productId: prodPhysical.id,
        sku: "CARD-P6-01",
        name: "RFID Card",
        unit: "cards",
        initialQuantity: 5,
        lowStockThreshold: 3,
      },
    });

    // 1. Create Supplier + PO with both digital account & physical stock items
    const sup = await createSupplier({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "manager",
      correlationId: "req_p6_sup",
      input: {
        supplierCode: "SUP-ALPHA-1",
        name: "Global SaaS Wholesale",
        supplierType: "digital_provider",
        defaultCurrency: "BDT",
      },
    });

    const poRes = await createPurchaseOrder({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "manager",
      correlationId: "req_p6_po",
      input: {
        supplierId: sup.id,
        poNumber: "PO-2027-P6",
        currency: "BDT",
        items: [
          {
            productId: prodDigital.id,
            itemType: "digital_account",
            description: "Claude Team Pool",
            quantityOrdered: 1,
            seatCapacityPerUnit: 5,
            unitCostMajor: "400.00",
          },
          {
            productId: prodPhysical.id,
            itemType: "physical_stock",
            description: "RFID Card Batch",
            quantityOrdered: 10,
            seatCapacityPerUnit: 1,
            unitCostMajor: "20.00",
          },
        ],
      },
    });
    // 400 + (10 * 20) = 600.00 BDT = 60000 paisa
    expect(poRes.po.totalMinor).toBe(60000n);

    // Cross-tenant IDOR denial
    await expect(
      getPurchaseOrderDetailForTenant({
        organizationId: orgB.id,
        actorRole: "owner",
        purchaseOrderId: poRes.po.id,
      }),
    ).rejects.toThrow(NotFoundError);

    // 2. Partial receiving integrates with Phase 5 inventory & digital accounts
    const digitalLine = poRes.items.find((i) => i.itemType === "digital_account")!;
    const physicalLine = poRes.items.find((i) => i.itemType === "physical_stock")!;

    const r1 = await receivePurchaseOrderItem({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "staff",
      correlationId: "req_p6_r1",
      purchaseOrderId: poRes.po.id,
      itemId: digitalLine.id,
      quantityToReceive: 1,
    });
    expect(r1.nextPoStatus).toBe("partially_received");

    const accounts = await harness.db
      .select()
      .from(digitalAccounts)
      .where(eq(digitalAccounts.organizationId, orgA.id));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]!.seatCapacity).toBe(5);
    expect(accounts[0]!.purchaseCostMinor).toBe(40000n);

    // Duplicate receiving rejected
    await expect(
      receivePurchaseOrderItem({
        organizationId: orgA.id,
        actorUserId: "p6_u_a",
        actorRole: "staff",
        correlationId: "req_p6_r1_dup",
        purchaseOrderId: poRes.po.id,
        itemId: digitalLine.id,
        quantityToReceive: 1,
      }),
    ).rejects.toThrow(ConflictError);

    // Receive physical stock -> increments inventory & creates stock movement
    const r2 = await receivePurchaseOrderItem({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "staff",
      correlationId: "req_p6_r2",
      purchaseOrderId: poRes.po.id,
      itemId: physicalLine.id,
      quantityToReceive: 10,
      inventoryItemId: invItem.id,
    });
    expect(r2.nextPoStatus).toBe("received");

    const [updatedInv] = await harness.db
      .select()
      .from(inventoryItems)
      .where(eq(inventoryItems.id, invItem.id));
    expect(updatedInv!.quantityOnHand).toBe(15);

    const moves = await harness.db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.referenceId, "PO-2027-P6"));
    expect(moves).toHaveLength(1);

    // 3. Supplier payments (partial, idempotency, overpayment guard)
    const pay1 = await recordSupplierPayment({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "manager",
      correlationId: "req_p6_sp1",
      input: {
        purchaseOrderId: poRes.po.id,
        amountMajor: "250.00",
        paymentMethod: "bank_transfer",
        idempotencyKey: "sp_idem_1",
      },
    });
    expect(pay1.nextPaidMinor).toBe(25000n);

    // Duplicate idempotency key rejected
    await expect(
      recordSupplierPayment({
        organizationId: orgA.id,
        actorUserId: "p6_u_a",
        actorRole: "manager",
        correlationId: "req_p6_sp1_dup",
        input: {
          purchaseOrderId: poRes.po.id,
          amountMajor: "250.00",
          paymentMethod: "bank_transfer",
          idempotencyKey: "sp_idem_1",
        },
      }),
    ).rejects.toThrow(ConflictError);

    // Overpayment rejected (remaining = 350.00)
    await expect(
      recordSupplierPayment({
        organizationId: orgA.id,
        actorUserId: "p6_u_a",
        actorRole: "manager",
        correlationId: "req_p6_sp_over",
        input: {
          purchaseOrderId: poRes.po.id,
          amountMajor: "400.00",
          paymentMethod: "cash",
        },
      }),
    ).rejects.toThrow(ValidationError);

    // 4. Customer sale + payment -> verify Analytics & Profitability exact BigInt math
    const { customer } = await createCustomer({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "owner",
      correlationId: "req_p6_cust",
      input: { displayName: "Paid Client", email: "client@p6.test" },
    });
    const sale = await createSale({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "owner",
      correlationId: "req_p6_sale",
      input: {
        customerId: customer.id,
        currency: "BDT",
        items: [{ planId: planDigital.id, quantity: 1, createSubscription: true }],
      },
    });
    await recordPayment({
      organizationId: orgA.id,
      actorUserId: "p6_u_a",
      actorRole: "owner",
      correlationId: "req_p6_cpay",
      input: {
        saleId: sale.sale.id,
        amountMajor: "1000.00",
        currency: "BDT",
        paymentMethod: "mfs",
        paidAt: "2027-01-01T12:00:00Z",
      },
    });

    const analyticsA = await getBusinessAnalyticsForTenant({
      organizationId: orgA.id,
      actorRole: "owner",
    });
    const bdt = analyticsA.byCurrency.find((c) => c.currency === "BDT")!;
    expect(bdt.netCollectedMinor).toBe(100000n);
    expect(bdt.procurementCostMinor).toBe(60000n);
    expect(bdt.supplierPayableMinor).toBe(35000n);
    expect(bdt.operationalCashMarginMinor).toBe(40000n);
    expect(bdt.marginBasisPoints).toBe(4000); // 40.00%
    expect(analyticsA.digitalAccountStats.totalSeats).toBe(5);
    expect(analyticsA.inventoryStats.totalUnitsOnHand).toBe(15);

    // Org B analytics completely isolated
    const analyticsB = await getBusinessAnalyticsForTenant({
      organizationId: orgB.id,
      actorRole: "owner",
    });
    expect(analyticsB.byCurrency).toHaveLength(0);
    expect(analyticsB.subscriptionMetrics.total).toBe(0);
  });
});
