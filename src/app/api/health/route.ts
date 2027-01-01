import type { NextRequest } from "next/server";
import { apiJsonError, apiJsonSuccess } from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import {
  getServerEnv,
  isEmailDeliveryConfigured,
  isTelegramConfigured,
} from "@/lib/env";

export async function GET(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    const env = getServerEnv();
    const emailConfigured = isEmailDeliveryConfigured();
    const telegramConfigured = isTelegramConfigured();
    const cronSecretConfigured = Boolean(process.env.CRON_SECRET?.trim());
    const resendWebhookConfigured = Boolean(
      process.env.RESEND_WEBHOOK_SECRET?.trim(),
    );
    const telegramWebhookConfigured = Boolean(
      process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
    );

    return apiJsonSuccess(
      {
        status: "ok",
        phase: "phase-3-production-readiness",
        environment: env.NODE_ENV,
        integrations: {
          emailDelivery: emailConfigured
            ? "configured"
            : "unconfigured_safe_mode",
          resendWebhook: resendWebhookConfigured
            ? "configured"
            : "unconfigured",
          telegramDelivery: telegramConfigured
            ? "configured"
            : "unconfigured_safe_mode",
          telegramWebhook: telegramWebhookConfigured
            ? "configured"
            : "unconfigured",
          schedulerAuth: cronSecretConfigured ? "configured" : "unconfigured",
        },
        timestamp: new Date().toISOString(),
      },
      correlationId,
    );
  } catch (error) {
    return apiJsonError(error, correlationId, {
      module: "health",
    });
  }
}
