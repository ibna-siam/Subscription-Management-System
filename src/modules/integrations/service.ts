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
import { buildResponsiveEmailHtml } from "@/modules/notifications/templates";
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

    const senderChanged =
      Boolean(existing) &&
      existing!.config.senderEmail?.toLowerCase() !==
        parsed.senderEmail.toLowerCase();

    const config: OrganizationIntegrationConfig = {
      ...(existing?.config ?? {}),
      senderEmail: parsed.senderEmail,
      senderName: parsed.senderName,
      ...(senderChanged || parsed.apiKey ? { domainVerified: false } : {}),
      ...(parsed.replyToEmail ? { replyToEmail: parsed.replyToEmail } : {}),
    };

    const nextStatus: IntegrationStatus = existing?.isDemoSimulated
      ? "demo"
      : !parsed.isEnabled
        ? "disabled"
        : existing?.lastTestStatus === "ok" && !parsed.apiKey && !senderChanged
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
  let sendOnly = false;
  let apiKeyMode: "send_only" | "full_access" | undefined =
    row.config.apiKeyMode;

  try {
    const res = await fetcher("https://api.resend.com/domains", {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (res.ok) {
      ok = true;
      apiKeyMode = "full_access";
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
        name?: string;
        message?: string;
      } | null;
      const rawMsg = body?.message ?? `Resend API returned HTTP ${res.status}`;
      const isRestrictedSendOnly =
        body?.name === "restricted_api_key" ||
        rawMsg.toLowerCase().includes("restricted to only send emails");

      if (isRestrictedSendOnly) {
        ok = true;
        sendOnly = true;
        apiKeyMode = "send_only";
        domainVerified = row.config.domainVerified ?? false;
      } else {
        errorMsg = rawMsg.replace(apiKey, "[REDACTED]");
      }
    }
  } catch (error) {
    errorMsg =
      error instanceof Error
        ? error.message.replace(apiKey, "[REDACTED]")
        : "Network error";
  }

  const nextStatus: IntegrationStatus = !ok
    ? "connection_failed"
    : sendOnly
      ? row.lastDeliveredAt
        ? "connected"
        : "configuration_required"
      : "connected";

  await db
    .update(organizationIntegrations)
    .set({
      status: nextStatus,
      config: {
        ...row.config,
        domainVerified,
        ...(apiKeyMode ? { apiKeyMode } : {}),
      },
      lastTestedAt: now,
      lastTestStatus: ok ? (sendOnly ? "send_only_ok" : "ok") : "failed",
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
    metadata: { ok, sendOnly, domainVerified },
  });

  return {
    ok,
    simulated: false,
    sendOnly,
    domainVerified,
    message: ok
      ? sendOnly
        ? "Send-only Resend API key detected. Resend restricts domain listing on send-only keys — click Send test email below to verify sending capability."
        : domainVerified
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

/**
 * Sends a REAL test email via the organization's encrypted BYOK Resend API key
 * to an explicitly provided authorized staff email destination.
 * Never falls back to global env credentials and never exposes the API key.
 */
export async function sendTestEmailIntegration(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  recipientEmail: string;
  encryptionKeyOverride?: string;
  fetchImpl?: typeof fetch;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });
  const to = z.string().trim().email("Enter a valid staff email address.").parse(params.recipientEmail);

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
  if (row.isDemoSimulated || row.status === "demo") {
    return {
      ok: true,
      simulated: true,
      message: "Simulated Demo test email. No external request was sent to Resend.",
    };
  }

  if (!row.encryptedSecret || !row.config.senderEmail) {
    throw new ValidationError("Save both Resend API key and sender email before sending a test email.");
  }

  const apiKey = decryptCredentialSecret(row.encryptedSecret, params.encryptionKeyOverride);
  const fromHeader = row.config.senderName
    ? `${row.config.senderName} <${row.config.senderEmail}>`
    : row.config.senderEmail;
  const fetcher = params.fetchImpl ?? fetch;

  let ok = false;
  let messageId: string | null = null;
  let errorMsg: string | null = null;

  try {
    const res = await fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [to],
        subject: "Test Alert — Subscription Ledger",
        text: `This is a test email confirming your organization's Resend integration is accepting outbound alerts.\nSent at: ${now.toISOString().slice(0, 19).replace("T", " ")} UTC`,
        html: buildResponsiveEmailHtml({
          orgName: row.config.senderName || "Your Workspace",
          badgeLabel: "TEST CONNECTION",
          tone: "success",
          heading: "Email Integration Verified",
          bodyText:
            "This test email confirms your organization's Resend integration is properly configured and accepting outbound admin alerts.",
          details: [
            { label: "Provider", value: "Resend API" },
            { label: "Recipient", value: to },
            { label: "Timestamp", value: `${now.toISOString().slice(0, 19).replace("T", " ")} UTC` },
          ],
        }),
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      id?: string;
      message?: string;
    } | null;

    if (res.ok && body?.id) {
      ok = true;
      messageId = body.id;
    } else {
      const rawMsg = body?.message ? body.message.replace(apiKey, "[REDACTED]") : "";
      if (res.status === 401) {
        errorMsg = "Invalid Resend API key. Check your key and save again.";
      } else if (res.status === 403) {
        errorMsg = rawMsg || "Sender domain is not verified in Resend or API key lacks send permission.";
      } else if (res.status === 429) {
        errorMsg = "Resend rate limit reached. Wait a moment and retry.";
      } else if (res.status === 422) {
        errorMsg = rawMsg || "Invalid sender or recipient email address.";
      } else {
        errorMsg = rawMsg || `Resend API returned HTTP ${res.status}`;
      }
    }
  } catch (error) {
    errorMsg =
      error instanceof Error
        ? error.message.replace(apiKey, "[REDACTED]")
        : "Network error reaching Resend.";
  }

  await db
    .update(organizationIntegrations)
    .set({
      status: ok ? "connected" : "connection_failed",
      lastTestedAt: now,
      lastTestStatus: ok ? "ok" : "failed",
      lastTestError: errorMsg,
      ...(ok ? { lastDeliveredAt: now } : {}),
      updatedBy: params.actorUserId,
      updatedAt: now,
    })
    .where(eq(organizationIntegrations.id, row.id));

  await recordActivity({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    action: "integration.resend_test_email_sent",
    entityType: "integration",
    entityId: row.id,
    correlationId: params.correlationId,
    metadata: { ok, hasMessageId: Boolean(messageId) },
  });

  return {
    ok,
    simulated: false,
    message: ok
      ? `Accepted by Resend (queued for delivery, ID: ${messageId}).`
      : errorMsg ?? "Failed to send test email via Resend.",
  };
}

/**
 * Sends a REAL test Telegram message via the organization's encrypted BYOK Bot Token
 * to an explicitly provided authorized staff chat ID.
 * Returns actionable Telegram error diagnostics without exposing the token.
 */
export async function sendTestTelegramIntegration(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  chatId: string;
  encryptionKeyOverride?: string;
  fetchImpl?: typeof fetch;
}) {
  assertRolePermission(params.actorRole, { settings: ["update"] });
  const chatId = z
    .string()
    .trim()
    .min(3, "Enter a valid Telegram chat ID (e.g. -100123456789 or user ID).")
    .max(64)
    .parse(params.chatId);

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
    return {
      ok: true,
      simulated: true,
      message: "Simulated Demo test message. No external request was sent to Telegram.",
    };
  }

  if (!row.encryptedSecret) {
    throw new ValidationError("Save your Telegram bot token before sending a test message.");
  }

  const token = decryptCredentialSecret(row.encryptedSecret, params.encryptionKeyOverride);
  const fetcher = params.fetchImpl ?? fetch;

  let ok = false;
  let messageId: string | null = null;
  let errorMsg: string | null = null;

  try {
    const res = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        parse_mode: "HTML",
        text: [
          `🟢 <b>Telegram Integration Verified</b>`,
          `<i>Subscription Ledger &middot; TEST CONNECTION</i>`,
          "",
          "This test message confirms your organization Telegram bot is connected and delivering admin alerts.",
          "",
          `<b>Chat ID:</b> <code>${chatId.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code>`,
          `<b>Timestamp:</b> ${now.toISOString().slice(0, 19).replace("T", " ")} UTC`,
          "",
          `<i>Automated internal alert</i>`,
        ].join("\n"),
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    } | null;

    if (res.ok && body?.ok && body.result?.message_id) {
      ok = true;
      messageId = String(body.result.message_id);
    } else {
      const desc = body?.description ?? `Telegram API returned HTTP ${res.status}`;
      const lower = desc.toLowerCase();
      errorMsg =
        res.status === 401 || lower.includes("unauthorized")
          ? "Invalid Telegram Bot Token. Check your token with @BotFather and save again."
          : res.status === 429
            ? "Telegram rate limit reached. Wait a moment and retry."
            : lower.includes("chat not found")
              ? row.config.botUsername
                ? `Chat not found — open @${row.config.botUsername} in Telegram, ensure the recipient has started the bot (/start), and verify your numeric Chat ID.`
                : "Chat not found — verify the numeric Chat ID and ensure the recipient has started the bot (/start)."
              : lower.includes("bot was blocked")
                ? "Bot was blocked by the recipient — unblock the bot in Telegram and retry."
                : desc.replace(token, "[REDACTED]");
    }
  } catch (error) {
    errorMsg =
      error instanceof Error
        ? error.message.replace(token, "[REDACTED]")
        : "Network error reaching Telegram.";
  }

  await db
    .update(organizationIntegrations)
    .set({
      status: ok ? "connected" : "connection_failed",
      config: ok ? { ...row.config, lastTestChatId: chatId } : row.config,
      lastTestedAt: now,
      lastTestStatus: ok ? "ok" : "failed",
      lastTestError: errorMsg,
      ...(ok ? { lastDeliveredAt: now } : {}),
      updatedBy: params.actorUserId,
      updatedAt: now,
    })
    .where(eq(organizationIntegrations.id, row.id));

  await recordActivity({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    action: "integration.telegram_test_message_sent",
    entityType: "integration",
    entityId: row.id,
    correlationId: params.correlationId,
    metadata: { ok, hasMessageId: Boolean(messageId) },
  });

  return {
    ok,
    simulated: false,
    message: ok
      ? `Test message delivered to Telegram (Message ID: ${messageId}).`
      : errorMsg ?? "Failed to send test message via Telegram.",
  };
}

/**
 * Reads recent Telegram bot updates (getUpdates) to help the admin discover
 * their numeric Chat ID right after pressing Start on their bot.
 */
export async function detectLatestTelegramChatId(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  encryptionKeyOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; chatId?: string; label?: string; message: string }> {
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

  if (!row || !row.encryptedSecret) {
    throw new NotFoundError("Save your Telegram bot token first.");
  }
  if (row.isDemoSimulated || row.status === "demo") {
    return {
      ok: false,
      message: "Simulated Demo integration cannot query Telegram updates.",
    };
  }

  const token = decryptCredentialSecret(
    row.encryptedSecret,
    params.encryptionKeyOverride,
  );
  const fetcher = params.fetchImpl ?? fetch;

  try {
    const res = await fetcher(`https://api.telegram.org/bot${token}/getUpdates?limit=10`, {
      method: "GET",
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: Array<{
        message?: {
          chat?: { id?: number; username?: string; first_name?: string; title?: string };
        };
      }>;
    } | null;

    if (!res.ok || !body?.ok) {
      const desc = body?.description ?? `HTTP ${res.status}`;
      return {
        ok: false,
        message: desc.toLowerCase().includes("webhook")
          ? "Webhook is active on this bot — enter your numeric Chat ID directly."
          : desc.replace(token, "[REDACTED]"),
      };
    }

    const updates = body.result ?? [];
    for (let i = updates.length - 1; i >= 0; i--) {
      const chat = updates[i]?.message?.chat;
      if (chat?.id !== undefined) {
        const label =
          chat.title ??
          ([chat.first_name, chat.username ? `@${chat.username}` : null]
            .filter(Boolean)
            .join(" ") || `Chat ${chat.id}`);
        return {
          ok: true,
          chatId: String(chat.id),
          label,
          message: `Detected Chat ID ${chat.id} (${label}). Click Send test message to verify delivery.`,
        };
      }
    }

    return {
      ok: false,
      message: row.config.botUsername
        ? `No messages found yet. Open @${row.config.botUsername} in Telegram, press Start, then click Detect Chat ID again.`
        : "No messages found yet. Open your bot in Telegram, press Start, then retry.",
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message.replace(token, "[REDACTED]")
          : "Network error reaching Telegram.",
    };
  }
}
