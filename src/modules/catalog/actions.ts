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
  createPlan,
  createProduct,
  setPlanActiveState,
  setProductActiveState,
  updatePlan,
  updateProduct,
} from "./service";

export async function createProductAction(input: {
  expectedOrganizationId?: string;
  sku?: string;
  name: string;
  description?: string;
  productType: string;
  fulfillmentMode: string;
  upstreamProviderName?: string;
}): Promise<ActionResult<{ id: string; sku: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { products: ["create"] },
    });
    const created = await createProduct({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/products");
    revalidatePath("/plans");
    return actionSuccess({ id: created.id, sku: created.sku }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "catalog" });
  }
}

export async function updateProductAction(input: {
  expectedOrganizationId?: string;
  productId: string;
  name: string;
  description?: string;
  productType: string;
  fulfillmentMode: string;
  upstreamProviderName?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { products: ["update"] },
    });
    const updated = await updateProduct({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      productId: input.productId,
      input,
    });
    revalidatePath("/products");
    revalidatePath(`/products/${input.productId}`);
    return actionSuccess({ id: updated.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "catalog" });
  }
}

export async function toggleProductActiveAction(input: {
  expectedOrganizationId?: string;
  productId: string;
  isActive: boolean;
}): Promise<ActionResult<{ id: string; isActive: boolean }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { products: ["archive"] },
    });
    const updated = await setProductActiveState({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      productId: input.productId,
      isActive: input.isActive,
    });
    revalidatePath("/products");
    revalidatePath(`/products/${input.productId}`);
    return actionSuccess(
      { id: updated.id, isActive: updated.isActive },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "catalog" });
  }
}

export async function createPlanAction(input: {
  expectedOrganizationId?: string;
  productId: string;
  name: string;
  description?: string;
  billingInterval: string;
  intervalCount: number;
  currency: string;
  priceMajor: string;
  defaultGracePeriodDays: number;
  defaultRenewalMode: string;
  notes?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { products: ["create"] },
    });
    const created = await createPlan({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/plans");
    revalidatePath("/products");
    revalidatePath(`/products/${input.productId}`);
    return actionSuccess({ id: created.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "catalog" });
  }
}

export async function updatePlanAction(input: {
  expectedOrganizationId?: string;
  planId: string;
  productId?: string;
  name: string;
  description?: string;
  billingInterval: string;
  intervalCount: number;
  currency: string;
  priceMajor: string;
  defaultGracePeriodDays: number;
  defaultRenewalMode: string;
  notes?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { products: ["update"] },
    });
    const updated = await updatePlan({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      planId: input.planId,
      input,
    });
    revalidatePath("/plans");
    if (input.productId) {
      revalidatePath(`/products/${input.productId}`);
    }
    return actionSuccess({ id: updated.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "catalog" });
  }
}

export async function togglePlanActiveAction(input: {
  expectedOrganizationId?: string;
  planId: string;
  productId?: string;
  isActive: boolean;
}): Promise<ActionResult<{ id: string; isActive: boolean }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { products: ["archive"] },
    });
    const updated = await setPlanActiveState({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      planId: input.planId,
      isActive: input.isActive,
    });
    revalidatePath("/plans");
    if (input.productId) {
      revalidatePath(`/products/${input.productId}`);
    }
    return actionSuccess(
      { id: updated.id, isActive: updated.isActive },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "catalog" });
  }
}
