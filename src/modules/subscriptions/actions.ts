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
  cancelSubscription,
  createRenewalSaleForSubscription,
  initiateManualRenewal,
  pauseSubscription,
  resumeSubscription,
} from "./service";

export async function pauseSubscriptionAction(input: {
  expectedOrganizationId?: string;
  subscriptionId: string;
  reason?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { subscriptions: ["pause"] },
    });
    const updated = await pauseSubscription({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      subscriptionId: input.subscriptionId,
      reason: input.reason,
    });
    revalidatePath("/subscriptions");
    revalidatePath(`/subscriptions/${input.subscriptionId}`);
    revalidatePath("/dashboard");
    return actionSuccess({ id: updated.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "subscriptions" });
  }
}

export async function resumeSubscriptionAction(input: {
  expectedOrganizationId?: string;
  subscriptionId: string;
  extendByPausedDuration?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { subscriptions: ["update"] },
    });
    const updated = await resumeSubscription({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      subscriptionId: input.subscriptionId,
      extendByPausedDuration: input.extendByPausedDuration,
    });
    revalidatePath("/subscriptions");
    revalidatePath(`/subscriptions/${input.subscriptionId}`);
    revalidatePath("/dashboard");
    return actionSuccess({ id: updated.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "subscriptions" });
  }
}

export async function cancelSubscriptionAction(input: {
  expectedOrganizationId?: string;
  subscriptionId: string;
  reason: string;
  atPeriodEnd?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { subscriptions: ["cancel"] },
    });
    const updated = await cancelSubscription({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      subscriptionId: input.subscriptionId,
      reason: input.reason,
      atPeriodEnd: input.atPeriodEnd,
    });
    revalidatePath("/subscriptions");
    revalidatePath(`/subscriptions/${input.subscriptionId}`);
    revalidatePath("/renewals");
    revalidatePath("/dashboard");
    return actionSuccess({ id: updated.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "subscriptions" });
  }
}

export async function initiateRenewalAction(input: {
  expectedOrganizationId?: string;
  subscriptionId: string;
  followUpNote?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { renewals: ["initiate"] },
    });
    const created = await initiateManualRenewal({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      subscriptionId: input.subscriptionId,
      followUpNote: input.followUpNote,
    });
    revalidatePath("/renewals");
    revalidatePath(`/subscriptions/${input.subscriptionId}`);
    return actionSuccess({ id: created.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "renewals" });
  }
}

export async function createRenewalSaleAction(input: {
  expectedOrganizationId?: string;
  subscriptionId: string;
  replacementPlanId?: string;
  followUpNote?: string;
}): Promise<
  ActionResult<{ saleId: string; saleNumber: string; reused: boolean }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { renewals: ["initiate"], sales: ["create"] },
    });
    const res = await createRenewalSaleForSubscription({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      subscriptionId: input.subscriptionId,
      replacementPlanId: input.replacementPlanId,
      followUpNote: input.followUpNote,
    });
    revalidatePath("/sales");
    revalidatePath(`/sales/${res.sale.id}`);
    revalidatePath("/renewals");
    revalidatePath(`/subscriptions/${input.subscriptionId}`);
    revalidatePath("/dashboard");
    return actionSuccess(
      {
        saleId: res.sale.id,
        saleNumber: res.sale.saleNumber,
        reused: res.reusedExistingSale,
      },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "renewals" });
  }
}
