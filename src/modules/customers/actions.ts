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
  createCustomer,
  generateTelegramLinkToken,
  setCustomerArchived,
  updateCustomer,
} from "./service";

export async function createCustomerAction(input: {
  expectedOrganizationId?: string;
  customerCode?: string;
  displayName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  address?: string;
  billingCurrency?: string;
  timezone?: string;
  telegramUsername?: string;
  telegramOptIn?: boolean;
  emailOptIn?: boolean;
  notes?: string;
}): Promise<
  ActionResult<{ id: string; customerCode: string; duplicateCount: number }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { customers: ["create"] },
    });
    const res = await createCustomer({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/customers");
    revalidatePath("/dashboard");

    const warning =
      res.duplicateWarnings.length > 0
        ? `Customer created, but ${res.duplicateWarnings.length} existing customer(s) share the same email or phone.`
        : undefined;

    return actionSuccess(
      {
        id: res.customer.id,
        customerCode: res.customer.customerCode,
        duplicateCount: res.duplicateWarnings.length,
      },
      correlationId,
      warning,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "customers" });
  }
}

export async function updateCustomerAction(input: {
  expectedOrganizationId?: string;
  customerId: string;
  displayName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  address?: string;
  billingCurrency?: string;
  timezone?: string;
  telegramUsername?: string;
  telegramOptIn?: boolean;
  emailOptIn?: boolean;
  notes?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { customers: ["update"] },
    });
    const res = await updateCustomer({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      customerId: input.customerId,
      input,
    });
    revalidatePath("/customers");
    revalidatePath(`/customers/${input.customerId}`);
    return actionSuccess({ id: res.customer.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "customers" });
  }
}

export async function setCustomerArchivedAction(input: {
  expectedOrganizationId?: string;
  customerId: string;
  archived: boolean;
}): Promise<ActionResult<{ id: string; isArchived: boolean }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { customers: ["archive"] },
    });
    const updated = await setCustomerArchived({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      customerId: input.customerId,
      archived: input.archived,
    });
    revalidatePath("/customers");
    revalidatePath(`/customers/${input.customerId}`);
    return actionSuccess(
      { id: updated.id, isArchived: updated.isArchived },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "customers" });
  }
}

export async function generateTelegramLinkAction(input: {
  expectedOrganizationId?: string;
  customerId: string;
}): Promise<
  ActionResult<{
    deepLinkUrl: string | null;
    token: string;
    expiresAt: string;
  }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { customers: ["update"] },
    });
    const res = await generateTelegramLinkToken({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      customerId: input.customerId,
    });
    revalidatePath(`/customers/${input.customerId}`);
    return actionSuccess(
      {
        deepLinkUrl: res.deepLinkUrl,
        token: res.token,
        expiresAt: res.expiresAt.toISOString(),
      },
      correlationId,
      res.deepLinkUrl
        ? undefined
        : "TELEGRAM_BOT_USERNAME is not configured. Token was generated securely; configure the bot username to create a direct t.me link.",
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "customers" });
  }
}
