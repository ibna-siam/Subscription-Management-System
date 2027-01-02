import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getPoolDb, withTransaction } from "@/db/client";
import {
  notifications,
  type NotificationStatus,
  organizationIntegrations,
} from "@/db/schema";
import { sendTransactionalEmail } from "@/lib/email";
import { logger } from "@/lib/logger";
import {
  resolveOrganizationEmailCredentials,
  resolveOrganizationTelegramCredentials,
} from "@/modules/integrations/provider-resolver";
import { claimDueNotificationsAtomic } from "./repository";
import { escapeTelegramHtml, sendTelegramMessage } from "./telegram";

const BACKOFF_SCHEDULE_SECONDS = [60, 300, 900, 3600, 21600] as const;

export function computeRetryDelaySeconds(params: {
  attemptCount: number;
  providerRetryAfterSeconds?: number;
  jitterRatio?: number;
}): number {
  if (
    params.providerRetryAfterSeconds &&
    params.providerRetryAfterSeconds > 0
  ) {
    const jitter = Math.ceil(
      params.providerRetryAfterSeconds * (params.jitterRatio ?? 0.1),
    );
    return params.providerRetryAfterSeconds + jitter;
  }

  const idx = Math.min(
    Math.max(0, params.attemptCount - 1),
    BACKOFF_SCHEDULE_SECONDS.length - 1,
  );
  const base = BACKOFF_SCHEDULE_SECONDS[idx]!;
  const jitter = Math.floor(base * (params.jitterRatio ?? 0.15));
  return base + jitter;
}

export async function runNotificationDispatcherJob(params?: {
  batchSize?: number;
  now?: Date;
  correlationId?: string;
  workerId?: string;
  emailEnvOverrides?: { RESEND_API_KEY?: string; EMAIL_FROM?: string };
  telegramEnvOverrides?: { TELEGRAM_BOT_TOKEN?: string };
}) {
  const now = params?.now ?? new Date();
  const batchSize = params?.batchSize ?? 25;
  const workerId =
    params?.workerId ?? `wrk_${crypto.randomBytes(6).toString("hex")}`;
  const correlationId =
    params?.correlationId ?? `job_notify_${crypto.randomUUID().slice(0, 8)}`;

  const claimed = await withTransaction(async (tx) =>
    claimDueNotificationsAtomic(
      {
        workerId,
        limit: batchSize,
        now,
        leaseDurationSeconds: 120,
      },
      tx,
    ),
  );

  const summary = {
    workerId,
    claimed: claimed.length,
    sent: 0,
    retryScheduled: 0,
    failedPermanent: 0,
    deadLetter: 0,
  };

  const poolDb = getPoolDb();

  for (const row of claimed) {
    if (row.channel === "email") {
      // Phase 8 BYOK: resolve credentials strictly for this row's organizationId
      const byokEmail = params?.emailEnvOverrides
        ? {
            source: "byok" as const,
            apiKey: params.emailEnvOverrides.RESEND_API_KEY,
            fromHeader: params.emailEnvOverrides.EMAIL_FROM,
          }
        : await resolveOrganizationEmailCredentials({
            organizationId: row.organization_id,
            executor: poolDb,
          });

      if (byokEmail.source === "demo_simulated") {
        await poolDb
          .update(notifications)
          .set({
            status: "skipped",
            lastError: byokEmail.reason ?? "Demo simulated — no external send.",
            leaseExpiresAt: null,
            updatedAt: new Date(),
          })
          .where(eq(notifications.id, row.id));
        summary.failedPermanent += 1;
        continue;
      }

      // Strictly block silent fallback to global env credentials when tenant BYOK is unconfigured.
      if (byokEmail.source === "unconfigured" && !params?.emailEnvOverrides) {
        await poolDb
          .update(notifications)
          .set({
            status: "failed_permanent",
            lastError: "Organization Resend integration is not configured or disabled.",
            leaseExpiresAt: null,
            updatedAt: new Date(),
          })
          .where(eq(notifications.id, row.id));
        summary.failedPermanent += 1;
        continue;
      }

      const emailOverrides =
        byokEmail.source === "byok" && byokEmail.apiKey && byokEmail.fromHeader
          ? {
              RESEND_API_KEY: byokEmail.apiKey,
              EMAIL_FROM: byokEmail.fromHeader,
            }
          : params?.emailEnvOverrides;

      const outcome = await sendTransactionalEmail(
        {
          to: row.recipient,
          subject: row.subject ?? "Subscription notification",
          text: row.body_text,
          html: row.body_html ?? `<p>${escapeTelegramHtml(row.body_text)}</p>`,
          category: "staff_invitation",
          correlationId,
        },
        emailOverrides,
      );

      if (outcome.delivered) {
        const sentAt = new Date();
        await poolDb
          .update(notifications)
          .set({
            status: "sent",
            providerMessageId: outcome.providerMessageId,
            providerStatusCode: 200,
            lastError: null,
            sentAt,
            leaseExpiresAt: null,
            updatedAt: sentAt,
          })
          .where(eq(notifications.id, row.id));
        await poolDb
          .update(organizationIntegrations)
          .set({ lastDeliveredAt: sentAt, updatedAt: sentAt })
          .where(
            and(
              eq(organizationIntegrations.organizationId, row.organization_id),
              eq(organizationIntegrations.provider, "resend"),
            ),
          );
        summary.sent += 1;
      } else {
        const isConfigMissing =
          outcome.reason === "EMAIL_PROVIDER_NOT_CONFIGURED";
        const exhausted = row.attempt_count >= row.max_attempts;
        const nextStatus: NotificationStatus = isConfigMissing
          ? "failed_permanent"
          : exhausted
            ? "dead_letter"
            : "retry_scheduled";
        const delaySec = computeRetryDelaySeconds({
          attemptCount: row.attempt_count,
          jitterRatio: Math.random() * 0.2,
        });

        await poolDb
          .update(notifications)
          .set({
            status: nextStatus,
            lastError: outcome.warningMessage,
            nextAttemptAt: new Date(now.getTime() + delaySec * 1000),
            leaseExpiresAt: null,
            updatedAt: new Date(),
          })
          .where(eq(notifications.id, row.id));

        if (nextStatus === "failed_permanent") summary.failedPermanent += 1;
        else if (nextStatus === "dead_letter") summary.deadLetter += 1;
        else summary.retryScheduled += 1;
      }
      continue;
    }

    // Telegram channel (Phase 8 BYOK: resolve strictly per organizationId)
    const byokTg = params?.telegramEnvOverrides
      ? {
          source: "byok" as const,
          botToken: params.telegramEnvOverrides.TELEGRAM_BOT_TOKEN,
        }
      : await resolveOrganizationTelegramCredentials({
          organizationId: row.organization_id,
          executor: poolDb,
        });

    if (byokTg.source === "demo_simulated") {
      await poolDb
        .update(notifications)
        .set({
          status: "skipped",
          lastError: byokTg.reason ?? "Demo simulated — no external send.",
          leaseExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(notifications.id, row.id));
      summary.failedPermanent += 1;
      continue;
    }

    // Strictly block silent fallback to global env credentials when tenant BYOK is unconfigured.
    if (byokTg.source === "unconfigured" && !params?.telegramEnvOverrides) {
      await poolDb
        .update(notifications)
        .set({
          status: "failed_permanent",
          lastError: "Organization Telegram integration is not configured or disabled.",
          leaseExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(notifications.id, row.id));
      summary.failedPermanent += 1;
      continue;
    }

    const tgOutcome = await sendTelegramMessage(
      {
        chatId: row.recipient,
        text: row.body_html ?? row.body_text,
        ...(row.body_html ? { parseMode: "HTML" as const } : {}),
        correlationId,
      },
      byokTg.source === "byok" && byokTg.botToken
        ? { TELEGRAM_BOT_TOKEN: byokTg.botToken }
        : params?.telegramEnvOverrides,
    );

    if (tgOutcome.ok) {
      const sentAt = new Date();
      await poolDb
        .update(notifications)
        .set({
          status: "sent",
          providerMessageId: tgOutcome.messageId,
          providerStatusCode: tgOutcome.statusCode,
          lastError: null,
          sentAt,
          leaseExpiresAt: null,
          updatedAt: sentAt,
        })
        .where(eq(notifications.id, row.id));
      await poolDb
        .update(organizationIntegrations)
        .set({ lastDeliveredAt: sentAt, updatedAt: sentAt })
        .where(
          and(
            eq(organizationIntegrations.organizationId, row.organization_id),
            eq(organizationIntegrations.provider, "telegram"),
          ),
        );
      summary.sent += 1;
    } else {
      const exhausted = row.attempt_count >= row.max_attempts;
      const nextStatus: NotificationStatus = !tgOutcome.retryable
        ? "failed_permanent"
        : exhausted
          ? "dead_letter"
          : "retry_scheduled";

      const delaySec = computeRetryDelaySeconds({
        attemptCount: row.attempt_count,
        providerRetryAfterSeconds: tgOutcome.retryAfterSeconds,
        jitterRatio: Math.random() * 0.2,
      });

      await poolDb
        .update(notifications)
        .set({
          status: nextStatus,
          providerStatusCode: tgOutcome.statusCode || null,
          lastError: `${tgOutcome.errorCode}: ${tgOutcome.errorMessage}`,
          nextAttemptAt: new Date(now.getTime() + delaySec * 1000),
          leaseExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(notifications.id, row.id));

      if (nextStatus === "failed_permanent") summary.failedPermanent += 1;
      else if (nextStatus === "dead_letter") summary.deadLetter += 1;
      else summary.retryScheduled += 1;
    }
  }

  logger.info("Notification dispatcher job completed", {
    correlationId,
    ...summary,
  });

  return summary;
}

export async function applyResendWebhookEvent(params: {
  eventType: string;
  providerMessageId: string;
  reason?: string;
}) {
  const mappedStatus: NotificationStatus | null =
    params.eventType === "email.sent"
      ? "sent"
      : params.eventType === "email.delivered"
        ? "delivered"
        : params.eventType === "email.delivery_delayed"
          ? "delayed"
          : params.eventType === "email.bounced"
            ? "bounced"
            : params.eventType === "email.complained"
              ? "complained"
              : null;

  if (!mappedStatus) {
    return { updated: false };
  }

  const poolDb = getPoolDb();
  const now = new Date();
  const updated = await poolDb
    .update(notifications)
    .set({
      status: mappedStatus,
      ...(mappedStatus === "delivered" ? { deliveredAt: now } : {}),
      ...(params.reason ? { lastError: params.reason } : {}),
      updatedAt: now,
    })
    .where(eq(notifications.providerMessageId, params.providerMessageId))
    .returning({ id: notifications.id });

  return { updated: updated.length > 0, mappedStatus };
}
