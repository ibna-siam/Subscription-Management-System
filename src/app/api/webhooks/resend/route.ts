import type { NextRequest } from "next/server";
import { apiJsonError, apiJsonSuccess } from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { verifyResendWebhookSignature } from "@/lib/crypto";
import { UnauthorizedError, ValidationError } from "@/lib/errors";
import { applyResendWebhookEvent } from "@/modules/notifications/dispatcher";

export async function POST(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!secret) {
      throw new UnauthorizedError("Resend webhook secret is not configured.");
    }

    const rawBody = await request.text();
    const isValid = verifyResendWebhookSignature({
      rawBody,
      svixId: request.headers.get("svix-id"),
      svixTimestamp: request.headers.get("svix-timestamp"),
      svixSignature: request.headers.get("svix-signature"),
      secret,
    });

    if (!isValid) {
      throw new UnauthorizedError("Invalid Resend webhook signature.");
    }

    let payload: {
      type?: string;
      data?: { email_id?: string; bounce?: { message?: string } };
    };
    try {
      payload = JSON.parse(rawBody) as typeof payload;
    } catch {
      throw new ValidationError("Invalid JSON webhook payload.");
    }
    const emailId = payload.data?.email_id;
    if (!payload.type || !emailId) {
      throw new ValidationError("Missing event type or email_id in webhook payload.");
    }

    const result = await applyResendWebhookEvent({
      eventType: payload.type,
      providerMessageId: emailId,
      reason: payload.data?.bounce?.message,
    });

    return apiJsonSuccess(result, correlationId);
  } catch (error) {
    return apiJsonError(error, correlationId, { webhook: "resend" });
  }
}
