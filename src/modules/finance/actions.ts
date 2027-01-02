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
  adjustAccountBalance,
  createFinancialAccount,
  recordExpense,
  transferBetweenAccounts,
  voidExpense,
} from "./service";

export async function createFinancialAccountAction(input: {
  expectedOrganizationId?: string;
  name: string;
  accountType: "cash" | "bank" | "mfs" | "other";
  institutionName?: string;
  accountNumberMasked?: string;
  currency: string;
  openingBalanceMajor?: string;
  notes?: string;
}): Promise<ActionResult<{ id: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { finance: ["manage_accounts"] },
    });
    const created = await createFinancialAccount({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/finance");
    return actionSuccess({ id: created.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "finance" });
  }
}

export async function transferBetweenAccountsAction(input: {
  expectedOrganizationId?: string;
  fromAccountId: string;
  toAccountId: string;
  amountMajor: string;
  description: string;
  occurredAt?: string;
  idempotencyKey?: string;
}): Promise<ActionResult<{ transferGroupId: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { finance: ["transfer"] },
    });
    const res = await transferBetweenAccounts({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/finance");
    return actionSuccess({ transferGroupId: res.transferGroupId }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "finance" });
  }
}

export async function adjustAccountBalanceAction(input: {
  expectedOrganizationId?: string;
  accountId: string;
  direction: "inflow" | "outflow";
  amountMajor: string;
  reason: string;
}): Promise<ActionResult<{ balanceAfterMinor: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { finance: ["manage_accounts"] },
    });
    const res = await adjustAccountBalance({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/finance");
    return actionSuccess(
      { balanceAfterMinor: res.balanceAfterMinor.toString() },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "finance" });
  }
}

export async function recordExpenseAction(input: {
  expectedOrganizationId?: string;
  categoryId: string;
  financialAccountId?: string;
  description: string;
  currency: string;
  amountMajor: string;
  paidMajor?: string;
  paymentMethod?: "cash" | "bank_transfer" | "mfs" | "card" | "other";
  expenseDate: string;
  referenceCode?: string;
  notes?: string;
}): Promise<ActionResult<{ id: string; expenseNumber: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { finance: ["record_expense"] },
    });
    const created = await recordExpense({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input,
    });
    revalidatePath("/finance");
    return actionSuccess(
      { id: created.id, expenseNumber: created.expenseNumber },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, { module: "finance" });
  }
}

export async function voidExpenseAction(input: {
  expectedOrganizationId?: string;
  expenseId: string;
  reason: string;
}): Promise<ActionResult<{ voidedId: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { finance: ["void"] },
    });
    const res = await voidExpense({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      expenseId: input.expenseId,
      reason: input.reason,
    });
    revalidatePath("/finance");
    return actionSuccess(res, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, { module: "finance" });
  }
}
