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
import {
  createPurchaseOrder,
  createSupplier,
  receivePurchaseOrderItem,
  recordSupplierPayment,
} from "./service";

export async function createSupplierAction(input: {
  supplierCode: string;
  name: string;
  supplierType:
    | "digital_provider"
    | "physical_supplier"
    | "service_provider"
    | "other";
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  defaultCurrency?: string | null;
  notes?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { procurement: ["create"] },
    });
    const created = await createSupplier({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath("/procurement/suppliers");
    return actionSuccess({ id: created.id }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function createPurchaseOrderAction(input: {
  supplierId: string;
  poNumber: string;
  currency: string;
  expectedAt?: string | null;
  notes?: string | null;
  items: Array<{
    productId: string;
    itemType: "physical_stock" | "digital_account" | "service";
    description: string;
    quantityOrdered: number;
    seatCapacityPerUnit: number;
    unitCostMajor: string;
  }>;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { procurement: ["create"] },
    });
    const res = await createPurchaseOrder({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath("/procurement/orders");
    return actionSuccess({ id: res.po.id }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function receivePurchaseOrderItemAction(input: {
  purchaseOrderId: string;
  itemId: string;
  quantityToReceive: number;
  accountIdentifierPrefix?: string | null;
}): Promise<ActionResult<{ nextPoStatus: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { procurement: ["receive"] },
    });
    const res = await receivePurchaseOrderItem({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      ...input,
    });
    revalidatePath(`/procurement/orders/${input.purchaseOrderId}`);
    revalidatePath("/procurement/orders");
    revalidatePath("/inventory");
    revalidatePath("/resources/accounts");
    return actionSuccess({ nextPoStatus: res.nextPoStatus }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function recordSupplierPaymentAction(input: {
  purchaseOrderId: string;
  financialAccountId?: string | null;
  amountMajor: string;
  paymentMethod: "cash" | "bank_transfer" | "mfs" | "card" | "other";
  paymentReference?: string | null;
  notes?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { procurement: ["pay"] },
    });
    const res = await recordSupplierPayment({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath(`/procurement/orders/${input.purchaseOrderId}`);
    revalidatePath("/procurement/orders");
    revalidatePath("/finance");
    return actionSuccess({ id: res.payment.id }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}
