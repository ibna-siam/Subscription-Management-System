"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { IntegrationProvider } from "@/db/schema";
import {
  type ActionResult,
  actionFailure,
  actionSuccess,
} from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { requireTenantContext } from "@/modules/organizations/context";
import {
  detectLatestTelegramChatId,
  disconnectIntegration,
  sendTestEmailIntegration,
  sendTestTelegramIntegration,
  testResendIntegration,
  testTelegramIntegration,
  upsertResendIntegration,
  upsertTelegramIntegration,
} from "./service";

export async function upsertResendIntegrationAction(input: {
  apiKey?: string;
  senderEmail: string;
  senderName: string;
  replyToEmail?: string;
  webhookSecret?: string;
  isEnabled: boolean;
}): Promise<ActionResult<{ status: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const saved = await upsertResendIntegration({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath("/settings/integrations");
    return actionSuccess({ status: saved.status }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function testResendIntegrationAction(): Promise<
  ActionResult<{ ok: boolean; simulated: boolean; message: string }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const res = await testResendIntegration({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
    });
    revalidatePath("/settings/integrations");
    return actionSuccess(
      { ok: res.ok, simulated: res.simulated, message: res.message },
      ctx.correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function upsertTelegramIntegrationAction(input: {
  botToken?: string;
  botUsername?: string;
  webhookSecret?: string;
  isEnabled: boolean;
}): Promise<ActionResult<{ status: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const saved = await upsertTelegramIntegration({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      input,
    });
    revalidatePath("/settings/integrations");
    return actionSuccess({ status: saved.status }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function testTelegramIntegrationAction(): Promise<
  ActionResult<{ ok: boolean; simulated: boolean; message: string }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const res = await testTelegramIntegration({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
    });
    revalidatePath("/settings/integrations");
    return actionSuccess(
      { ok: res.ok, simulated: res.simulated, message: res.message },
      ctx.correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function sendTestEmailIntegrationAction(
  recipientEmail: string,
): Promise<ActionResult<{ ok: boolean; simulated: boolean; message: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const res = await sendTestEmailIntegration({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      recipientEmail,
    });
    revalidatePath("/settings/integrations");
    return actionSuccess(res, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function sendTestTelegramIntegrationAction(
  chatId: string,
): Promise<ActionResult<{ ok: boolean; simulated: boolean; message: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const res = await sendTestTelegramIntegration({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      chatId,
    });
    revalidatePath("/settings/integrations");
    return actionSuccess(res, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function detectTelegramChatIdAction(): Promise<
  ActionResult<{ ok: boolean; chatId?: string; label?: string; message: string }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const res = await detectLatestTelegramChatId({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
    });
    return actionSuccess(res, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}

export async function disconnectIntegrationAction(
  provider: IntegrationProvider,
): Promise<ActionResult<{ status: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);
  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      permissions: { settings: ["update"] },
    });
    const res = await disconnectIntegration({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId: ctx.correlationId,
      provider,
    });
    revalidatePath("/settings/integrations");
    return actionSuccess({ status: res.status }, ctx.correlationId);
  } catch (error) {
    return actionFailure(error, correlationId);
  }
}
