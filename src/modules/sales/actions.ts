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
import { createSale, recordPayment, recordRefund } from "./service";

export async function createSaleAction(input: {
  expectedOrganizationId?: string;
  customerId: string;
  currency: string;
  manualExchangeRate?: string;
  taxMajor?: string;
  saleType?: "initial" | "renewal";
  saveAsDraft?: boolean;
  notes?: string;
  items: Array<{
    planId: string;
    quantity: number;
    unitPriceMajor?: string;
    discountMajor?: string;
    createSubscription?: boolean;
  }>;
}): Promise<ActionResult<{ id: string; saleNumber: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { sales: ["create"] },
    });
    const res = await createSale({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/sales");
    revalidatePath("/subscriptions");
    revalidatePath("/dashboard");
    revalidatePath("/settings");
    return actionSuccess(
      { id: res.sale.id, saleNumber: res.sale.saleNumber },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "sales" });
  }
}

export async function recordPaymentAction(input: {
  expectedOrganizationId?: string;
  saleId: string;
  financialAccountId?: string;
  subscriptionId?: string;
  renewalEventId?: string;
  amountMajor: string;
  currency: string;
  settledSaleCurrencyMajor?: string;
  manualExchangeRate?: string;
  paymentMethod: "cash" | "bank_transfer" | "mfs" | "card" | "other";
  paymentReference?: string;
  idempotencyKey?: string;
  paidAt: string;
  notes?: string;
}): Promise<ActionResult<{ id: string; saleStatus: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { payments: ["record"] },
    });
    const res = await recordPayment({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/sales");
    revalidatePath(`/sales/${input.saleId}`);
    revalidatePath("/payments");
    revalidatePath("/subscriptions");
    revalidatePath("/renewals");
    revalidatePath("/notifications");
    revalidatePath("/dashboard");
    revalidatePath("/finance");
    return actionSuccess(
      { id: res.payment.id, saleStatus: res.saleStatus },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "payments" });
  }
}

export async function recordRefundAction(input: {
  expectedOrganizationId?: string;
  paymentId: string;
  financialAccountId?: string;
  amountMajor: string;
  manualExchangeRate?: string;
  reason: string;
  refundReference?: string;
  idempotencyKey?: string;
  refundedAt: string;
  cancelSubscriptionId?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { payments: ["refund"] },
    });
    const created = await recordRefund({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/refunds");
    revalidatePath("/payments");
    revalidatePath("/sales");
    revalidatePath("/subscriptions");
    revalidatePath("/dashboard");
    revalidatePath("/finance");
    return actionSuccess({ id: created.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "refunds" });
  }
}
