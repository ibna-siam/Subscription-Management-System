import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  type IntegrationProvider,
  type IntegrationStatus,
  type OrganizationIntegrationConfig,
  organizationIntegrations,
  type OrganizationRole,
} from "@/db/schema";
import {
  decryptCredentialSecret,
  encryptCredentialSecret,
} from "@/lib/credential-vault";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import { assertRolePermission } from "@/modules/rbac/permissions";

export function maskSecret(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 6) return "****";
  const prefix = trimmed.startsWith("re_")
    ? "re_"
    : trimmed.startsWith("whsec_")
      ? "whsec_"
      : trimmed.slice(0, 3);
  const suffix = trimmed.slice(-4);
  return `${prefix}****${suffix}`;
}

export interface SafeIntegrationView {
  provider: IntegrationProvider;
  status: IntegrationStatus;
  isEnabled: boolean;
  isDemoSimulated: boolean;
  maskedSecret: string | null;
  hasWebhookSecret: boolean;
  config: OrganizationIntegrationConfig;
  lastTestedAt: Date | null;
  lastTestStatus: string | null;
  lastTestError: string | null;
  lastDeliveredAt: Date | null;
  updatedAt: Date | null;
}

function toSafeView(
  provider: IntegrationProvider,
  row?: typeof organizationIntegrations.$inferSelect,
): SafeIntegrationView {
  if (!row) {
    return {
      provider,
      status: "not_connected",
      isEnabled: false,
      isDemoSimulated: false,
      maskedSecret: null,
      hasWebhookSecret: false,
      config: {},
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestError: null,
      lastDeliveredAt: null,
      updatedAt: null,
    };
  }

  return {
    provider,
    status: row.status as IntegrationStatus,
    isEnabled: row.isEnabled,
    isDemoSimulated: row.isDemoSimulated,
    maskedSecret: row.maskedSecret,
    hasWebhookSecret: Boolean(row.encryptedWebhookSecret),
    config: row.config ?? {},
    lastTestedAt: row.lastTestedAt,
    lastTestStatus: row.lastTestStatus,
    lastTestError: row.lastTestError,
    lastDeliveredAt: row.lastDeliveredAt,
    updatedAt: row.updatedAt,
  };
}

export async function listOrganizationIntegrationsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  executor?: DbExecutor;
}): Promise<SafeIntegrationView[]> {
  assertRolePermission(params.actorRole, { settings: ["read"] });
  const executor = params.executor ?? getDb();

  const rows = await executor
    .select()
    .from(organizationIntegrations)
    .where(eq(organizationIntegrations.organizationId, params.organizationId));

  const byProvider = new Map(rows.map((r) => [r.provider, r]));
  return [
    toSafeView("resend", byProvider.get("resend")),
    toSafeView("telegram", byProvider.get("telegram")),
  ];
}

export const upsertResendSchema = z.object({
  apiKey: z.string().trim().min(8).max(200).optional(),
  senderEmail: z.string().trim().email("Enter a valid sender email address."),
  senderName: z.string().trim().min(1).max(100),
  replyToEmail: z.string().trim().email().optional().or(z.literal("")),
  webhookSecret: z.string().trim().min(8).max(200).optional().or(z.literal("")),
  isEnabled: z.boolean().default(true),
});

export async function upsertResendIntegration(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof upsertResendSchema>;
  encryptionKeyOverride?: string;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });
  const parsed = upsertResendSchema.parse(params.input);

  return withTransaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(organizationIntegrations)
      .where(
        and(
          eq(organizationIntegrations.organizationId, params.organizationId),
          eq(organizationIntegrations.provider, "resend"),
        ),
      )
      .limit(1);

    if (!existing && !parsed.apiKey) {
      throw new ValidationError("Resend API key is required to connect.");
    }

    const encryptedSecret = parsed.apiKey
      ? encryptCredentialSecret(parsed.apiKey, params.encryptionKeyOverride)
      : existing!.encryptedSecret;
    const maskedSecret = parsed.apiKey
      ? maskSecret(parsed.apiKey)
      : existing!.maskedSecret;
    const encryptedWebhookSecret = parsed.webhookSecret
      ? encryptCredentialSecret(
          parsed.webhookSecret,
          params.encryptionKeyOverride,
        )
      : existing?.encryptedWebhookSecret ?? null;

    const config: OrganizationIntegrationConfig = {
      ...(existing?.config ?? {}),
      senderEmail: parsed.senderEmail,
      senderName: parsed.senderName,
      ...(parsed.replyToEmail ? { replyToEmail: parsed.replyToEmail } : {}),
    };

    const nextStatus: IntegrationStatus = existing?.isDemoSimulated
      ? "demo"
      : !parsed.isEnabled
        ? "disabled"
        : existing?.lastTestStatus === "ok" && !parsed.apiKey
          ? "connected"
          : "configuration_required";

    const now = new Date();
    const [saved] = existing
      ? await tx
          .update(organizationIntegrations)
          .set({
            status: nextStatus,
            isEnabled: parsed.isEnabled,
            isDemoSimulated: false,
            encryptedSecret,
            encryptedWebhookSecret,
            maskedSecret,
            config,
            updatedBy: params.actorUserId,
            updatedAt: now,
          })
          .where(eq(organizationIntegrations.id, existing.id))
          .returning()
      : await tx
          .insert(organizationIntegrations)
          .values({
            organizationId: params.organizationId,
            provider: "resend",
            status: parsed.isEnabled ? "configuration_required" : "disabled",
            isEnabled: parsed.isEnabled,
            isDemoSimulated: false,
            encryptedSecret,
            encryptedWebhookSecret,
            maskedSecret,
            config,
            createdBy: params.actorUserId,
            updatedBy: params.actorUserId,
          })
          .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: existing
          ? "integration.resend_updated"
          : "integration.resend_connected",
        entityType: "integration",
        entityId: saved!.id,
        correlationId: params.correlationId,
        metadata: {
          provider: "resend",
          senderEmail: parsed.senderEmail,
          isEnabled: parsed.isEnabled,
          secretRotated: Boolean(parsed.apiKey),
        },
      },
      tx,
    );

    return toSafeView("resend", saved!);
  });
}

export async function testResendIntegration(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  encryptionKeyOverride?: string;
  fetchImpl?: typeof fetch;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });

  const db = getDb();
  const [row] = await db
    .select()
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, params.organizationId),
        eq(organizationIntegrations.provider, "resend"),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError("Resend integration is not configured.");
  }

  const now = new Date();
  // Simulated demo integration NEVER calls real Resend API
  if (row.isDemoSimulated || row.status === "demo") {
    await db
      .update(organizationIntegrations)
      .set({
        lastTestedAt: now,
        lastTestStatus: "simulated_ok",
        lastTestError: null,
        updatedAt: now,
      })
      .where(eq(organizationIntegrations.id, row.id));

    return {
      ok: true,
      simulated: true,
      message:
        "Simulated Demo check passed. No external request was sent to Resend.",
    };
  }

  if (!row.encryptedSecret) {
    throw new ValidationError("Resend API key is missing.");
  }

  const apiKey = decryptCredentialSecret(
    row.encryptedSecret,
    params.encryptionKeyOverride,
  );
  const fetcher = params.fetchImpl ?? fetch;

  let ok = false;
  let errorMsg: string | null = null;
  let domainVerified = false;

  try {
    const res = await fetcher("https://api.resend.com/domains", {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (res.ok) {
      ok = true;
      const body = (await res.json().catch(() => null)) as {
        data?: Array<{ name?: string; status?: string }>;
      } | null;
      const senderDomain = row.config.senderEmail?.split("@")[1]?.toLowerCase();
      if (senderDomain && body?.data) {
        domainVerified = body.data.some(
          (d) =>
            d.name?.toLowerCase() === senderDomain && d.status === "verified",
        );
      }
    } else {
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      errorMsg = body?.message ?? `Resend API returned HTTP ${res.status}`;
    }
  } catch (error) {
    errorMsg =
      error instanceof Error ? error.message.replace(apiKey, "[REDACTED]") : "Network error";
  }

  await db
    .update(organizationIntegrations)
    .set({
      status: ok ? "connected" : "connection_failed",
      config: { ...row.config, domainVerified },
      lastTestedAt: now,
      lastTestStatus: ok ? "ok" : "failed",
      lastTestError: errorMsg,
      updatedBy: params.actorUserId,
      updatedAt: now,
    })
    .where(eq(organizationIntegrations.id, row.id));

  await recordActivity({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    action: "integration.resend_tested",
    entityType: "integration",
    entityId: row.id,
    correlationId: params.correlationId,
    metadata: { ok, domainVerified },
  });

  return {
    ok,
    simulated: false,
    domainVerified,
    message: ok
      ? domainVerified
        ? "API authentication succeeded and sender domain is verified."
        : "API authentication succeeded, but sender domain is not yet verified in Resend."
      : errorMsg ?? "Resend connection failed.",
  };
}

export const upsertTelegramSchema = z.object({
  botToken: z.string().trim().min(10).max(200).optional(),
  botUsername: z.string().trim().max(100).optional().or(z.literal("")),
  webhookSecret: z.string().trim().min(12).max(200).optional().or(z.literal("")),
  isEnabled: z.boolean().default(true),
});

export async function upsertTelegramIntegration(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: z.input<typeof upsertTelegramSchema>;
  encryptionKeyOverride?: string;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });
  const parsed = upsertTelegramSchema.parse(params.input);

  return withTransaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(organizationIntegrations)
      .where(
        and(
          eq(organizationIntegrations.organizationId, params.organizationId),
          eq(organizationIntegrations.provider, "telegram"),
        ),
      )
      .limit(1);

    if (!existing && !parsed.botToken) {
      throw new ValidationError("Telegram bot token is required to connect.");
    }

    const encryptedSecret = parsed.botToken
      ? encryptCredentialSecret(parsed.botToken, params.encryptionKeyOverride)
      : existing!.encryptedSecret;
    const maskedSecret = parsed.botToken
      ? maskSecret(parsed.botToken)
      : existing!.maskedSecret;

    const generatedWebhookSecret =
      !existing?.encryptedWebhookSecret && !parsed.webhookSecret
        ? crypto.randomBytes(24).toString("base64url")
        : null;
    const rawWebhookSecret = parsed.webhookSecret || generatedWebhookSecret;
    const encryptedWebhookSecret = rawWebhookSecret
      ? encryptCredentialSecret(rawWebhookSecret, params.encryptionKeyOverride)
      : existing?.encryptedWebhookSecret ?? null;

    const config: OrganizationIntegrationConfig = {
      ...(existing?.config ?? {}),
      ...(parsed.botUsername
        ? { botUsername: parsed.botUsername.replace(/^@/, "") }
        : {}),
    };

    const nextStatus: IntegrationStatus = !parsed.isEnabled
      ? "disabled"
      : existing?.lastTestStatus === "ok" && !parsed.botToken
        ? "connected"
        : "configuration_required";

    const [saved] = existing
      ? await tx
          .update(organizationIntegrations)
          .set({
            status: nextStatus,
            isEnabled: parsed.isEnabled,
            isDemoSimulated: false,
            encryptedSecret,
            encryptedWebhookSecret,
            maskedSecret,
            config,
            updatedBy: params.actorUserId,
            updatedAt: new Date(),
          })
          .where(eq(organizationIntegrations.id, existing.id))
          .returning()
      : await tx
          .insert(organizationIntegrations)
          .values({
            organizationId: params.organizationId,
            provider: "telegram",
            status: parsed.isEnabled ? "configuration_required" : "disabled",
            isEnabled: parsed.isEnabled,
            isDemoSimulated: false,
            encryptedSecret,
            encryptedWebhookSecret,
            maskedSecret,
            config,
            createdBy: params.actorUserId,
            updatedBy: params.actorUserId,
          })
          .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: existing
          ? "integration.telegram_updated"
          : "integration.telegram_connected",
        entityType: "integration",
        entityId: saved!.id,
        correlationId: params.correlationId,
        metadata: {
          provider: "telegram",
          botUsername: config.botUsername ?? null,
          isEnabled: parsed.isEnabled,
          tokenRotated: Boolean(parsed.botToken),
        },
      },
      tx,
    );

    return toSafeView("telegram", saved!);
  });
}

export async function testTelegramIntegration(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  encryptionKeyOverride?: string;
  fetchImpl?: typeof fetch;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });

  const db = getDb();
  const [row] = await db
    .select()
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, params.organizationId),
        eq(organizationIntegrations.provider, "telegram"),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError("Telegram integration is not configured.");
  }

  const now = new Date();
  if (row.isDemoSimulated || row.status === "demo") {
    await db
      .update(organizationIntegrations)
      .set({
        lastTestedAt: now,
        lastTestStatus: "simulated_ok",
        lastTestError: null,
        updatedAt: now,
      })
      .where(eq(organizationIntegrations.id, row.id));

    return {
      ok: true,
      simulated: true,
      botUsername: row.config.botUsername ?? "DemoSubBot",
      message:
        "Simulated Demo check passed. No external request was sent to Telegram.",
    };
  }

  if (!row.encryptedSecret) {
    throw new ValidationError("Telegram bot token is missing.");
  }

  const token = decryptCredentialSecret(
    row.encryptedSecret,
    params.encryptionKeyOverride,
  );
  const fetcher = params.fetchImpl ?? fetch;

  let ok = false;
  let errorMsg: string | null = null;
  let botUsername = row.config.botUsername;
  let botId = row.config.botId;
  let botFirstName = row.config.botFirstName;

  try {
    const res = await fetcher(`https://api.telegram.org/bot${token}/getMe`, {
      method: "GET",
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: { id?: number; username?: string; first_name?: string };
    } | null;

    if (res.ok && body?.ok && body.result) {
      ok = true;
      botUsername = body.result.username ?? botUsername;
      botId = body.result.id ? String(body.result.id) : botId;
      botFirstName = body.result.first_name ?? botFirstName;
    } else {
      errorMsg = body?.description ?? `Telegram API returned HTTP ${res.status}`;
    }
  } catch (error) {
    errorMsg =
      error instanceof Error ? error.message.replace(token, "[REDACTED]") : "Network error";
  }

  await db
    .update(organizationIntegrations)
    .set({
      status: ok ? "connected" : "connection_failed",
      config: { ...row.config, botUsername, botId, botFirstName },
      lastTestedAt: now,
      lastTestStatus: ok ? "ok" : "failed",
      lastTestError: errorMsg,
      updatedBy: params.actorUserId,
      updatedAt: now,
    })
    .where(eq(organizationIntegrations.id, row.id));

  await recordActivity({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    action: "integration.telegram_tested",
    entityType: "integration",
    entityId: row.id,
    correlationId: params.correlationId,
    metadata: { ok, botUsername: botUsername ?? null },
  });

  return {
    ok,
    simulated: false,
    botUsername,
    message: ok
      ? `Verified bot @${botUsername ?? "unknown"} via getMe.`
      : errorMsg ?? "Telegram verification failed.",
  };
}

export async function disconnectIntegration(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  provider: IntegrationProvider;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });

  return withTransaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(organizationIntegrations)
      .where(
        and(
          eq(organizationIntegrations.organizationId, params.organizationId),
          eq(organizationIntegrations.provider, params.provider),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Integration not found.");
    }

    const [updated] = await tx
      .update(organizationIntegrations)
      .set({
        status: "not_connected",
        isEnabled: false,
        isDemoSimulated: false,
        encryptedSecret: null,
        encryptedWebhookSecret: null,
        maskedSecret: null,
        config: {},
        lastTestStatus: null,
        lastTestError: null,
        updatedBy: params.actorUserId,
        updatedAt: new Date(),
      })
      .where(eq(organizationIntegrations.id, existing.id))
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: `integration.${params.provider}_disconnected`,
        entityType: "integration",
        entityId: existing.id,
        correlationId: params.correlationId,
        metadata: { provider: params.provider },
      },
      tx,
    );

    return toSafeView(params.provider, updated!);
  });
}
