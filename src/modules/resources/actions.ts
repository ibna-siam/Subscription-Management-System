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
  allocateSeatToSubscription,
  createDigitalAccount,
  releaseAllocation,
  revealDigitalAccountCredentials,
} from "./service";

export async function createDigitalAccountAction(input: {
  productId: string;
  planId?: string | null;
  accountIdentifier: string;
  label: string;
  providerName?: string | null;
  seatCapacity: number;
  financialAccountId?: string | null;
  supplierId?: string | null;
  purchaseCostMajor?: string | null;
  purchaseCurrency?: string | null;
  expiresAt?: string | null;
  credentialsPlaintext?: string | null;
  notes?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { resources: ["create"] },
    });
    const created = await createDigitalAccount({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath("/resources/accounts");
    revalidatePath("/finance");
    return actionSuccess({ id: created.id }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function allocateSeatAction(input: {
  digitalAccountId: string;
  subscriptionId: string;
  seatLabel?: string | null;
  notes?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { resources: ["allocate"] },
    });
    const alloc = await allocateSeatToSubscription({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      ...input,
    });
    revalidatePath(`/resources/accounts/${input.digitalAccountId}`);
    revalidatePath("/resources/accounts");
    revalidatePath("/resources/allocations");
    return actionSuccess({ id: alloc.id }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function releaseAllocationAction(input: {
  allocationId: string;
  digitalAccountId: string;
  reason: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { resources: ["allocate"] },
    });
    const updated = await releaseAllocation({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      allocationId: input.allocationId,
      reason: input.reason,
    });
    revalidatePath(`/resources/accounts/${input.digitalAccountId}`);
    revalidatePath("/resources/accounts");
    revalidatePath("/resources/allocations");
    return actionSuccess({ id: updated.id }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function revealCredentialsAction(
  accountId: string,
): Promise<ActionResult<{ plaintext: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { resources: ["view_credentials"] },
    });
    const res = await revealDigitalAccountCredentials({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      accountId,
    });
    revalidatePath("/activity-logs");
    return actionSuccess(res, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}
