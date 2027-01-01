import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  inventoryItems,
  type InventoryStatus,
  type OrganizationRole,
  products,
  STOCK_MOVEMENT_TYPES,
  stockMovements,
} from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import { assertRolePermission } from "@/modules/rbac/permissions";

export function deriveInventoryStatus(
  quantityOnHand: number,
  lowStockThreshold: number,
  currentStatus?: InventoryStatus,
): InventoryStatus {
  if (currentStatus === "archived") return "archived";
  if (quantityOnHand <= 0) return "out_of_stock";
  if (quantityOnHand <= lowStockThreshold) return "low_stock";
  return "in_stock";
}

export const createInventoryItemSchema = z.object({
  productId: z.string().uuid(),
  sku: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(140),
  unit: z.string().trim().min(1).max(32).default("pcs"),
  initialQuantity: z.number().int().min(0).default(0),
  lowStockThreshold: z.number().int().min(0).default(5),
  notes: z.string().trim().max(1500).optional().nullable(),
});

export async function createInventoryItem(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof createInventoryItemSchema>;
}) {
  assertRolePermission(params.actorRole, { inventory: ["create"] });
  const parsed = createInventoryItemSchema.parse(params.input);

  try {
    return await withTransaction(async (tx) => {
      const [prod] = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.organizationId, params.organizationId),
            eq(products.id, parsed.productId),
          ),
        )
        .limit(1);
      if (!prod) {
        throw new NotFoundError("Product not found in this organization.");
      }

      const status = deriveInventoryStatus(
        parsed.initialQuantity,
        parsed.lowStockThreshold,
      );

      const [created] = await tx
        .insert(inventoryItems)
        .values({
          organizationId: params.organizationId,
          productId: parsed.productId,
          sku: parsed.sku,
          name: parsed.name,
          unit: parsed.unit,
          quantityOnHand: parsed.initialQuantity,
          lowStockThreshold: parsed.lowStockThreshold,
          status,
          notes: parsed.notes ?? null,
        })
        .returning();

      if (parsed.initialQuantity > 0) {
        await tx.insert(stockMovements).values({
          organizationId: params.organizationId,
          inventoryItemId: created!.id,
          movementType: "receive",
          quantityDelta: parsed.initialQuantity,
          balanceAfter: parsed.initialQuantity,
          reason: "Initial stock balance",
          recordedBy: params.actorUserId,
        });
      }

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "inventory.item_created",
          entityType: "inventory_item",
          entityId: created!.id,
          correlationId: params.correlationId,
          metadata: {
            sku: parsed.sku,
            initialQuantity: parsed.initialQuantity,
          },
        },
        tx,
      );

      return created!;
    });
  } catch (error) {
    const cause =
      error instanceof Error && "cause" in error && error.cause instanceof Error
        ? (error.cause as Error & { code?: string })
        : null;
    if (cause?.code === "23505") {
      throw new ConflictError(
        "An inventory item with this SKU already exists in your organization.",
      );
    }
    throw error;
  }
}

export const recordStockMovementSchema = z.object({
  inventoryItemId: z.string().uuid(),
  movementType: z.enum(STOCK_MOVEMENT_TYPES),
  quantity: z.number().int().refine((n) => n !== 0, "Quantity must be non-zero."),
  reason: z.string().trim().min(2).max(500),
  referenceType: z.string().trim().max(60).optional().nullable(),
  referenceId: z.string().trim().max(120).optional().nullable(),
});

export async function recordStockMovement(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof recordStockMovementSchema>;
}) {
  assertRolePermission(params.actorRole, { inventory: ["adjust"] });
  const parsed = recordStockMovementSchema.parse(params.input);

  const delta =
    parsed.movementType === "issue"
      ? -Math.abs(parsed.quantity)
      : parsed.movementType === "receive" || parsed.movementType === "return"
        ? Math.abs(parsed.quantity)
        : parsed.quantity;

  return withTransaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.organizationId, params.organizationId),
          eq(inventoryItems.id, parsed.inventoryItemId),
        ),
      )
      .for("update")
      .limit(1);

    if (!item) {
      throw new NotFoundError("Inventory item not found.");
    }
    if (item.status === "archived") {
      throw new ConflictError("Cannot move stock for an archived item.");
    }

    const nextBalance = item.quantityOnHand + delta;
    if (nextBalance < 0) {
      throw new ValidationError(
        `Insufficient stock. Available: ${item.quantityOnHand} ${item.unit}.`,
      );
    }

    const nextStatus = deriveInventoryStatus(
      nextBalance,
      item.lowStockThreshold,
      item.status as InventoryStatus,
    );

    const [updatedItem] = await tx
      .update(inventoryItems)
      .set({
        quantityOnHand: nextBalance,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(inventoryItems.id, item.id))
      .returning();

    const [movement] = await tx
      .insert(stockMovements)
      .values({
        organizationId: params.organizationId,
        inventoryItemId: item.id,
        movementType: parsed.movementType,
        quantityDelta: delta,
        balanceAfter: nextBalance,
        referenceType: parsed.referenceType ?? null,
        referenceId: parsed.referenceId ?? null,
        reason: parsed.reason,
        recordedBy: params.actorUserId,
      })
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: `inventory.stock_${parsed.movementType}`,
        entityType: "inventory_item",
        entityId: item.id,
        correlationId: params.correlationId,
        metadata: {
          delta,
          balanceAfter: nextBalance,
          reason: parsed.reason,
        },
      },
      tx,
    );

    return { item: updatedItem!, movement: movement! };
  });
}

export async function listInventoryForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { inventory: ["read"] });
  const executor = params.executor ?? getDb();

  const [items, movements] = await Promise.all([
    executor
      .select({
        id: inventoryItems.id,
        productId: inventoryItems.productId,
        productName: products.name,
        sku: inventoryItems.sku,
        name: inventoryItems.name,
        unit: inventoryItems.unit,
        quantityOnHand: inventoryItems.quantityOnHand,
        lowStockThreshold: inventoryItems.lowStockThreshold,
        status: inventoryItems.status,
        updatedAt: inventoryItems.updatedAt,
      })
      .from(inventoryItems)
      .innerJoin(products, eq(products.id, inventoryItems.productId))
      .where(eq(inventoryItems.organizationId, params.organizationId))
      .orderBy(desc(inventoryItems.updatedAt)),
    executor
      .select({
        id: stockMovements.id,
        inventoryItemId: stockMovements.inventoryItemId,
        itemName: inventoryItems.name,
        sku: inventoryItems.sku,
        movementType: stockMovements.movementType,
        quantityDelta: stockMovements.quantityDelta,
        balanceAfter: stockMovements.balanceAfter,
        reason: stockMovements.reason,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(
        inventoryItems,
        eq(inventoryItems.id, stockMovements.inventoryItemId),
      )
      .where(eq(stockMovements.organizationId, params.organizationId))
      .orderBy(desc(stockMovements.createdAt))
      .limit(100),
  ]);

  const lowStockItems = items.filter(
    (i) => i.status === "low_stock" || i.status === "out_of_stock",
  );

  return { items, movements, lowStockItems };
}
