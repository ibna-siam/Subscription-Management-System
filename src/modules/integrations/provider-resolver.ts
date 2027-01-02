import { and, eq } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import {
  type IntegrationProvider,
  organizationIntegrations,
} from "@/db/schema";
import { decryptCredentialSecret } from "@/lib/credential-vault";
import { logger } from "@/lib/logger";

export interface ResolvedEmailProvider {
  source: "byok" | "demo_simulated" | "unconfigured";
  apiKey?: string;
  senderEmail?: string;
  senderName?: string;
  fromHeader?: string;
  replyToEmail?: string;
  webhookSecret?: string;
  reason?: string;
}

export interface ResolvedTelegramProvider {
  source: "byok" | "demo_simulated" | "unconfigured";
  botToken?: string;
  botUsername?: string;
  webhookSecret?: string;
  reason?: string;
}

function formatFromHeader(senderEmail: string, senderName?: string): string {
  const cleanEmail = senderEmail.trim();
  const cleanName = senderName?.trim();
  if (!cleanName) return cleanEmail;
  return `${cleanName} <${cleanEmail}>`;
}

/**
 * Resolves the Resend credentials strictly for `organizationId`.
 * Never falls back to another tenant's credentials.
 */
export async function resolveOrganizationEmailCredentials(
  params: {
    organizationId: string;
    encryptionKeyOverride?: string;
    executor?: DbExecutor;
  },
): Promise<ResolvedEmailProvider> {
  const executor = params.executor ?? getDb();
  const [row] = await executor
    .select()
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, params.organizationId),
        eq(organizationIntegrations.provider, "resend" satisfies IntegrationProvider),
      ),
    )
    .limit(1);

  if (!row) {
    return {
      source: "unconfigured",
      reason: "No Resend integration configured for this organization.",
    };
  }

  if (row.isDemoSimulated || row.status === "demo") {
    return {
      source: "demo_simulated",
      senderEmail: row.config.senderEmail ?? "demo@example.invalid",
      senderName: row.config.senderName ?? "Demo Workspace",
      fromHeader: formatFromHeader(
        row.config.senderEmail ?? "demo@example.invalid",
        row.config.senderName ?? "Demo Workspace",
      ),
      reason: "Demo simulated integration — no external email sent.",
    };
  }

  if (!row.isEnabled || row.status === "disabled") {
    return {
      source: "unconfigured",
      reason: "Resend integration is disabled for this organization.",
    };
  }

  if (!row.encryptedSecret || !row.config.senderEmail) {
    return {
      source: "unconfigured",
      reason: "Resend API key or sender email is missing.",
    };
  }

  try {
    const apiKey = decryptCredentialSecret(
      row.encryptedSecret,
      params.encryptionKeyOverride,
    );
    const webhookSecret = row.encryptedWebhookSecret
      ? decryptCredentialSecret(
          row.encryptedWebhookSecret,
          params.encryptionKeyOverride,
        )
      : undefined;

    return {
      source: "byok",
      apiKey,
      senderEmail: row.config.senderEmail,
      senderName: row.config.senderName,
      fromHeader: formatFromHeader(row.config.senderEmail, row.config.senderName),
      replyToEmail: row.config.replyToEmail,
      webhookSecret,
    };
  } catch (error) {
    logger.error("Failed to decrypt organization Resend credentials", {
      organizationId: params.organizationId,
      code: "INTEGRATION_DECRYPT_FAILED",
      error: error instanceof Error ? error.message : "unknown",
    });
    return {
      source: "unconfigured",
      reason:
        "Unable to decrypt organization Resend credentials. Check RESOURCE_ENCRYPTION_KEY.",
    };
  }
}

/**
 * Resolves the Telegram Bot credentials strictly for `organizationId`.
 * Never falls back to another tenant's credentials.
 */
export async function resolveOrganizationTelegramCredentials(
  params: {
    organizationId: string;
    encryptionKeyOverride?: string;
    executor?: DbExecutor;
  },
): Promise<ResolvedTelegramProvider> {
  const executor = params.executor ?? getDb();
  const [row] = await executor
    .select()
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, params.organizationId),
        eq(
          organizationIntegrations.provider,
          "telegram" satisfies IntegrationProvider,
        ),
      ),
    )
    .limit(1);

  if (!row) {
    return {
      source: "unconfigured",
      reason: "No Telegram integration configured for this organization.",
    };
  }

  if (row.isDemoSimulated || row.status === "demo") {
    return {
      source: "demo_simulated",
      botUsername: row.config.botUsername ?? "DemoSubBot",
      reason: "Demo simulated integration — no external Telegram message sent.",
    };
  }

  if (!row.isEnabled || row.status === "disabled") {
    return {
      source: "unconfigured",
      reason: "Telegram integration is disabled for this organization.",
    };
  }

  if (!row.encryptedSecret) {
    return {
      source: "unconfigured",
      reason: "Telegram bot token is missing.",
    };
  }

  try {
    const botToken = decryptCredentialSecret(
      row.encryptedSecret,
      params.encryptionKeyOverride,
    );
    const webhookSecret = row.encryptedWebhookSecret
      ? decryptCredentialSecret(
          row.encryptedWebhookSecret,
          params.encryptionKeyOverride,
        )
      : undefined;

    return {
      source: "byok",
      botToken,
      botUsername: row.config.botUsername,
      webhookSecret,
    };
  } catch (error) {
    logger.error("Failed to decrypt organization Telegram credentials", {
      organizationId: params.organizationId,
      code: "INTEGRATION_DECRYPT_FAILED",
      error: error instanceof Error ? error.message : "unknown",
    });
    return {
      source: "unconfigured",
      reason:
        "Unable to decrypt organization Telegram credentials. Check RESOURCE_ENCRYPTION_KEY.",
    };
  }
}
