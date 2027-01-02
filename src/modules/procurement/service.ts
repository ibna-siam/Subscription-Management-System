import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  digitalAccounts,
  inventoryItems,
  type InventoryStatus,
  organization,
  type OrganizationRole,
  PAYMENT_METHODS,
  products,
  PURCHASE_ITEM_TYPES,
  purchaseOrderItems,
  purchaseOrders,
  stockMovements,
  SUPPLIER_TYPES,
  supplierPayments,
  suppliers,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import {
  convertMinorUnitsWithQuote,
  parseMajorToMinorUnits,
} from "@/modules/currency";
import { findLatestEffectiveRate } from "@/modules/exchange-rates/repository";
import { postAccountTransactionAtomic } from "@/modules/finance/ledger";
import { deriveInventoryStatus } from "@/modules/inventory/service";
import { assertRolePermission } from "@/modules/rbac/permissions";

function mapPgConflict(error: unknown, message: string): never {
  const cause =
    error instanceof Error && "cause" in error && error.cause instanceof Error
      ? (error.cause as Error & { code?: string })
      : null;
  if (cause?.code === "23505") {
    throw new ConflictError(message);
  }
  throw error;
}

export const createSupplierSchema = z.object({
  supplierCode: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(160),
  supplierType: z.enum(SUPPLIER_TYPES).default("digital_provider"),
  contactName: z.string().trim().max(120).optional().nullable(),
  email: z.string().trim().email().optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  defaultCurrency: z.string().trim().length(3).optional().nullable(),
  notes: z.string().trim().max(1500).optional().nullable(),
});

export async function createSupplier(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof createSupplierSchema>;
}) {
  assertRolePermission(params.actorRole, { procurement: ["create"] });
  const parsed = createSupplierSchema.parse(params.input);

  try {
    return await withTransaction(async (tx) => {
      const [created] = await tx
        .insert(suppliers)
        .values({
          organizationId: params.organizationId,
          supplierCode: parsed.supplierCode.toUpperCase(),
          name: parsed.name,
          supplierType: parsed.supplierType,
          contactName: parsed.contactName || null,
          email: parsed.email || null,
          phone: parsed.phone || null,
          address: parsed.address || null,
          defaultCurrency: parsed.defaultCurrency
            ? parsed.defaultCurrency.toUpperCase()
            : null,
          notes: parsed.notes || null,
        })
        .returning();

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "supplier.created",
          entityType: "supplier",
          entityId: created!.id,
          correlationId: params.correlationId,
          metadata: { supplierCode: created!.supplierCode, name: created!.name },
        },
        tx,
      );

      return created!;
    });
  } catch (error) {
    mapPgConflict(error, "A supplier with this code already exists.");
  }
}

export async function listSuppliersForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { procurement: ["read"] });
  const executor = params.executor ?? getDb();

  return executor
    .select()
    .from(suppliers)
    .where(eq(suppliers.organizationId, params.organizationId))
    .orderBy(desc(suppliers.createdAt));
}

export const createPurchaseOrderSchema = z.object({
  supplierId: z.string().uuid(),
  poNumber: z.string().trim().min(2).max(60),
  currency: z.string().trim().length(3),
  expectedAt: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(1500).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        itemType: z.enum(PURCHASE_ITEM_TYPES).default("physical_stock"),
        description: z.string().trim().min(2).max(200),
        quantityOrdered: z.number().int().min(1).max(10000),
        seatCapacityPerUnit: z.number().int().min(1).max(500).default(1),
        unitCostMajor: z.string().trim().min(1),
      }),
    )
    .min(1),
});

export async function createPurchaseOrder(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof createPurchaseOrderSchema>;
}) {
  assertRolePermission(params.actorRole, { procurement: ["create"] });
  const parsed = createPurchaseOrderSchema.parse(params.input);
  const currency = parsed.currency.toUpperCase();

  try {
    return await withTransaction(async (tx) => {
      const [org] = await tx
        .select()
        .from(organization)
        .where(eq(organization.id, params.organizationId))
        .limit(1);
      if (!org) throw new NotFoundError("Organization not found.");

      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(
          and(
            eq(suppliers.organizationId, params.organizationId),
            eq(suppliers.id, parsed.supplierId),
          ),
        )
        .limit(1);
      if (!sup) throw new NotFoundError("Supplier not found.");

      const baseCurrency = org.baseCurrency.toUpperCase();
      let rateStr = "1.00000000";
      if (currency !== baseCurrency) {
        const direct = await findLatestEffectiveRate(
          {
            organizationId: params.organizationId,
            baseCurrency: currency,
            quoteCurrency: baseCurrency,
            asOf: new Date(),
          },
          tx,
        );
        if (!direct) {
          throw new ValidationError(
            `No exchange rate found for ${currency} to ${baseCurrency}. Add one in Exchange Rates first.`,
          );
        }
        rateStr = String(direct.rate);
      }

      let totalMinor = 0n;
      const preparedItems = parsed.items.map((it) => {
        const unitCostMinor = parseMajorToMinorUnits(it.unitCostMajor, currency);
        const lineTotalMinor = unitCostMinor * BigInt(it.quantityOrdered);
        totalMinor += lineTotalMinor;
        return {
          ...it,
          unitCostMinor,
          lineTotalMinor,
        };
      });

      const totalBaseMinor =
        currency === baseCurrency
          ? totalMinor
          : convertMinorUnitsWithQuote({
              amountMinor: totalMinor,
              fromCurrency: currency,
              toCurrency: baseCurrency,
              quote: {
                baseCurrency: currency,
                quoteCurrency: baseCurrency,
                rate: rateStr,
              },
            });

      const [po] = await tx
        .insert(purchaseOrders)
        .values({
          organizationId: params.organizationId,
          supplierId: sup.id,
          poNumber: parsed.poNumber.toUpperCase(),
          status: "ordered",
          currency,
          baseCurrencySnapshot: baseCurrency,
          exchangeRateToBase: rateStr,
          totalMinor,
          totalBaseMinor,
          paidMinor: 0n,
          expectedAt: parsed.expectedAt ? new Date(parsed.expectedAt) : null,
          notes: parsed.notes || null,
          createdBy: params.actorUserId,
        })
        .returning();

      const insertedItems = [];
      for (const item of preparedItems) {
        const [prod] = await tx
          .select({
            id: products.id,
            name: products.name,
            productType: products.productType,
            fulfillmentMode: products.fulfillmentMode,
          })
          .from(products)
          .where(
            and(
              eq(products.organizationId, params.organizationId),
              eq(products.id, item.productId),
            ),
          )
          .limit(1);
        if (!prod) {
          throw new NotFoundError("Product not found in this organization.");
        }
        const isPhysicalProduct =
          prod.productType === "physical_membership" ||
          prod.fulfillmentMode === "physical_access";
        if (item.itemType === "digital_account" && isPhysicalProduct) {
          throw new ValidationError(
            `Physical product '${prod.name}' cannot be ordered as a digital account.`,
          );
        }
        if (item.itemType === "physical_stock" && !isPhysicalProduct) {
          throw new ValidationError(
            `Digital product '${prod.name}' cannot be ordered as physical stock.`,
          );
        }

        const [createdItem] = await tx
          .insert(purchaseOrderItems)
          .values({
            organizationId: params.organizationId,
            purchaseOrderId: po!.id,
            productId: prod.id,
            itemType: item.itemType,
            description: item.description,
            quantityOrdered: item.quantityOrdered,
            quantityReceived: 0,
            seatCapacityPerUnit: item.seatCapacityPerUnit,
            unitCostMinor: item.unitCostMinor,
            lineTotalMinor: item.lineTotalMinor,
          })
          .returning();
        insertedItems.push(createdItem!);
      }

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "procurement.po_created",
          entityType: "purchase_order",
          entityId: po!.id,
          correlationId: params.correlationId,
          metadata: {
            poNumber: po!.poNumber,
            supplierId: sup.id,
            currency,
            totalMinor: totalMinor.toString(),
          },
        },
        tx,
      );

      return { po: po!, items: insertedItems };
    });
  } catch (error) {
    mapPgConflict(error, "A purchase order with this PO number already exists.");
  }
}

export async function receivePurchaseOrderItem(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  purchaseOrderId: string;
  itemId: string;
  quantityToReceive: number;
  inventoryItemId?: string | null;
  accountIdentifierPrefix?: string | null;
}) {
  assertRolePermission(params.actorRole, { procurement: ["receive"] });
  if (params.quantityToReceive < 1) {
    throw new ValidationError("Receive quantity must be at least 1.");
  }

  return withTransaction(async (tx) => {
    const [po] = await tx
      .select()
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, params.organizationId),
          eq(purchaseOrders.id, params.purchaseOrderId),
        ),
      )
      .for("update")
      .limit(1);
    if (!po) throw new NotFoundError("Purchase order not found.");
    if (po.status === "canceled") {
      throw new ConflictError("Cannot receive items on a canceled purchase order.");
    }

    const [poItem] = await tx
      .select()
      .from(purchaseOrderItems)
      .where(
        and(
          eq(purchaseOrderItems.organizationId, params.organizationId),
          eq(purchaseOrderItems.purchaseOrderId, po.id),
          eq(purchaseOrderItems.id, params.itemId),
        ),
      )
      .for("update")
      .limit(1);
    if (!poItem) throw new NotFoundError("Purchase order item not found.");

    const remaining = poItem.quantityOrdered - poItem.quantityReceived;
    if (params.quantityToReceive > remaining) {
      throw new ConflictError(
        `Cannot receive ${params.quantityToReceive}; only ${remaining} unit(s) remain.`,
      );
    }

    const [poProduct] = await tx
      .select({
        id: products.id,
        name: products.name,
        productType: products.productType,
        fulfillmentMode: products.fulfillmentMode,
      })
      .from(products)
      .where(
        and(
          eq(products.organizationId, params.organizationId),
          eq(products.id, poItem.productId),
        ),
      )
      .limit(1);
    if (!poProduct) {
      throw new NotFoundError("Linked product not found in this organization.");
    }
    const isPhysicalProduct =
      poProduct.productType === "physical_membership" ||
      poProduct.fulfillmentMode === "physical_access";
    if (poItem.itemType === "digital_account" && isPhysicalProduct) {
      throw new ValidationError(
        `Physical product '${poProduct.name}' cannot be received as a digital account.`,
      );
    }
    if (poItem.itemType === "physical_stock" && !isPhysicalProduct) {
      throw new ValidationError(
        `Digital product '${poProduct.name}' cannot be received as physical stock.`,
      );
    }

    const nextReceived = poItem.quantityReceived + params.quantityToReceive;
    await tx
      .update(purchaseOrderItems)
      .set({ quantityReceived: nextReceived })
      .where(eq(purchaseOrderItems.id, poItem.id));

    // Phase 5 Integration: Physical Stock Movement
    if (poItem.itemType === "physical_stock") {
      const targetInvId = params.inventoryItemId;
      let invItem;
      if (targetInvId) {
        [invItem] = await tx
          .select()
          .from(inventoryItems)
          .where(
            and(
              eq(inventoryItems.organizationId, params.organizationId),
              eq(inventoryItems.id, targetInvId),
            ),
          )
          .for("update")
          .limit(1);
      } else {
        [invItem] = await tx
          .select()
          .from(inventoryItems)
          .where(
            and(
              eq(inventoryItems.organizationId, params.organizationId),
              eq(inventoryItems.productId, poItem.productId),
            ),
          )
          .for("update")
          .limit(1);
      }

      if (!invItem) {
        throw new ValidationError(
          "No matching physical inventory item exists for this purchase order line item. Create the inventory item first before receiving stock.",
        );
      }
      if (invItem.status === "archived") {
        throw new ConflictError(
          "Cannot receive stock into an archived inventory item. Restore it first.",
        );
      }

      const nextBalance = invItem.quantityOnHand + params.quantityToReceive;
      const nextStatus = deriveInventoryStatus(
        nextBalance,
        invItem.lowStockThreshold,
        invItem.status as InventoryStatus,
      );
      await tx
        .update(inventoryItems)
        .set({
          quantityOnHand: nextBalance,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(inventoryItems.id, invItem.id));

      await tx.insert(stockMovements).values({
        organizationId: params.organizationId,
        inventoryItemId: invItem.id,
        movementType: "receive",
        quantityDelta: params.quantityToReceive,
        balanceAfter: nextBalance,
        referenceType: "purchase_order",
        referenceId: po.poNumber,
        reason: `Received from PO ${po.poNumber}: ${poItem.description}`,
        recordedBy: params.actorUserId,
      });
    }

    // Phase 5 Integration: Register purchased digital accounts
    if (poItem.itemType === "digital_account") {
      const prefix =
        params.accountIdentifierPrefix?.trim() ||
        `${po.poNumber.toLowerCase()}-${poItem.id.slice(0, 6)}`;
      for (let i = 0; i < params.quantityToReceive; i += 1) {
        const seq = poItem.quantityReceived + i + 1;
        await tx.insert(digitalAccounts).values({
          organizationId: params.organizationId,
          productId: poItem.productId,
          accountIdentifier: `${prefix}-${seq}`,
          label: `${poItem.description} #${seq}`,
          status: "available",
          seatCapacity: poItem.seatCapacityPerUnit,
          occupiedSeats: 0,
          purchaseCostMinor: poItem.unitCostMinor,
          purchaseCurrency: po.currency,
          purchasedAt: po.orderedAt,
          notes: `Acquired via PO ${po.poNumber}`,
          createdBy: params.actorUserId,
        });
      }
    }

    // Recalculate PO status
    const allItems = await tx
      .select()
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.purchaseOrderId, po.id));

    const fullyReceived = allItems.every(
      (i) => i.quantityReceived >= i.quantityOrdered,
    );
    const anyReceived = allItems.some((i) => i.quantityReceived > 0);
    const nextPoStatus = fullyReceived
      ? "received"
      : anyReceived
        ? "partially_received"
        : po.status;

    await tx
      .update(purchaseOrders)
      .set({ status: nextPoStatus, updatedAt: new Date() })
      .where(eq(purchaseOrders.id, po.id));

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "procurement.item_received",
        entityType: "purchase_order",
        entityId: po.id,
        correlationId: params.correlationId,
        metadata: {
          poNumber: po.poNumber,
          itemId: poItem.id,
          quantityToReceive: params.quantityToReceive,
          nextPoStatus,
        },
      },
      tx,
    );

    return { nextPoStatus, quantityReceived: nextReceived };
  });
}

export const recordSupplierPaymentSchema = z.object({
  purchaseOrderId: z.string().uuid(),
  financialAccountId: z.string().uuid().optional().nullable(),
  amountMajor: z.string().trim().min(1),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentReference: z.string().trim().max(120).optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional().nullable(),
  paidAt: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export async function recordSupplierPayment(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof recordSupplierPaymentSchema>;
}) {
  assertRolePermission(params.actorRole, { procurement: ["pay"] });
  const parsed = recordSupplierPaymentSchema.parse(params.input);

  try {
    return await withTransaction(async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.organizationId, params.organizationId),
            eq(purchaseOrders.id, parsed.purchaseOrderId),
          ),
        )
        .for("update")
        .limit(1);
      if (!po) throw new NotFoundError("Purchase order not found.");
      if (po.status === "canceled") {
        throw new ConflictError("Cannot record payment against a canceled purchase order.");
      }

      const amountMinor = parseMajorToMinorUnits(parsed.amountMajor, po.currency);
      if (amountMinor <= 0n) {
        throw new ValidationError("Payment amount must be positive.");
      }

      const outstanding = po.totalMinor - po.paidMinor;
      if (amountMinor > outstanding) {
        throw new ValidationError(
          "Supplier payment exceeds the remaining purchase order balance.",
        );
      }

      const amountBaseMinor =
        po.currency === po.baseCurrencySnapshot
          ? amountMinor
          : convertMinorUnitsWithQuote({
              amountMinor,
              fromCurrency: po.currency,
              toCurrency: po.baseCurrencySnapshot,
              quote: {
                baseCurrency: po.currency,
                quoteCurrency: po.baseCurrencySnapshot,
                rate: po.exchangeRateToBase,
              },
            });

      const paidAt = parsed.paidAt ? new Date(parsed.paidAt) : new Date();
      const [payment] = await tx
        .insert(supplierPayments)
        .values({
          organizationId: params.organizationId,
          supplierId: po.supplierId,
          purchaseOrderId: po.id,
          financialAccountId: parsed.financialAccountId || null,
          paymentReference: parsed.paymentReference || null,
          idempotencyKey: parsed.idempotencyKey || null,
          paymentMethod: parsed.paymentMethod,
          currency: po.currency,
          amountMinor,
          baseCurrencySnapshot: po.baseCurrencySnapshot,
          exchangeRateToBase: po.exchangeRateToBase,
          amountBaseMinor,
          paidAt,
          notes: parsed.notes || null,
          recordedBy: params.actorUserId,
        })
        .returning();

      if (parsed.financialAccountId) {
        await postAccountTransactionAtomic(
          {
            organizationId: params.organizationId,
            financialAccountId: parsed.financialAccountId,
            direction: "outflow",
            transactionType: "supplier_payment",
            currency: po.currency,
            amountMinor,
            referenceType: "supplier_payment",
            referenceId: payment!.id,
            description: `Supplier payment for PO ${po.poNumber}${parsed.paymentReference ? ` (Ref: ${parsed.paymentReference})` : ""}`,
            idempotencyKey: `supplier_pay:${payment!.id}`,
            occurredAt: paidAt,
            recordedBy: params.actorUserId,
          },
          tx,
        );
      }

      const nextPaid = po.paidMinor + amountMinor;
      await tx
        .update(purchaseOrders)
        .set({ paidMinor: nextPaid, updatedAt: new Date() })
        .where(eq(purchaseOrders.id, po.id));

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "procurement.supplier_payment_recorded",
          entityType: "purchase_order",
          entityId: po.id,
          correlationId: params.correlationId,
          metadata: {
            poNumber: po.poNumber,
            amountMinor: amountMinor.toString(),
            currency: po.currency,
          },
        },
        tx,
      );

      return { payment: payment!, nextPaidMinor: nextPaid };
    });
  } catch (error) {
    mapPgConflict(
      error,
      "Duplicate supplier payment detected (idempotency key already used).",
    );
  }
}

export async function listPurchaseOrdersForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { procurement: ["read"] });
  const executor = params.executor ?? getDb();

  return executor
    .select({
      po: purchaseOrders,
      supplierName: suppliers.name,
      supplierCode: suppliers.supplierCode,
      itemCount: sql<number>`(SELECT COUNT(*)::int FROM purchase_order_items poi WHERE poi.purchase_order_id = ${purchaseOrders.id})`,
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(eq(purchaseOrders.organizationId, params.organizationId))
    .orderBy(desc(purchaseOrders.createdAt));
}

export async function getPurchaseOrderDetailForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  purchaseOrderId: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { procurement: ["read"] });
  const executor = params.executor ?? getDb();

  const [header] = await executor
    .select({
      po: purchaseOrders,
      supplierName: suppliers.name,
      supplierCode: suppliers.supplierCode,
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(
      and(
        eq(purchaseOrders.organizationId, params.organizationId),
        eq(purchaseOrders.id, params.purchaseOrderId),
      ),
    )
    .limit(1);

  if (!header) throw new NotFoundError("Purchase order not found.");

  const [items, payments] = await Promise.all([
    executor
      .select({
        item: purchaseOrderItems,
        productName: products.name,
      })
      .from(purchaseOrderItems)
      .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
      .where(
        and(
          eq(purchaseOrderItems.organizationId, params.organizationId),
          eq(purchaseOrderItems.purchaseOrderId, header.po.id),
        ),
      ),
    executor
      .select()
      .from(supplierPayments)
      .where(
        and(
          eq(supplierPayments.organizationId, params.organizationId),
          eq(supplierPayments.purchaseOrderId, header.po.id),
        ),
      )
      .orderBy(desc(supplierPayments.paidAt)),
  ]);

  return { header, items, payments };
}
