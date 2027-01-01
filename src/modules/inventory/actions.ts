"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  type ActionResult,
  actionFailure,
  actionSuccess,
} from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { requireTenantContext } from "@/modules/organizations/context";
import { createInventoryItem, recordStockMovement } from "./service";

export async function createInventoryItemAction(input: {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  initialQuantity: number;
  lowStockThreshold: number;
  notes?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { inventory: ["create"] },
    });
    const created = await createInventoryItem({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath("/inventory");
    return actionSuccess({ id: created.id }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function recordStockMovementAction(input: {
  inventoryItemId: string;
  movementType: "receive" | "issue" | "adjust" | "return";
  quantity: number;
  reason: string;
}): Promise<ActionResult<{ balanceAfter: number }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { inventory: ["adjust"] },
    });
    const res = await recordStockMovement({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath("/inventory");
    return actionSuccess(
      { balanceAfter: res.item.quantityOnHand },
      ctx.correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}
