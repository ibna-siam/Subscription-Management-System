import { Resend } from "resend";
import { logger } from "./logger";

export type TransactionalEmailCategory =
  | "email_verification"
  | "password_reset"
  | "staff_invitation";

export interface SendTransactionalEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  category: TransactionalEmailCategory;
  correlationId?: string;
}

export type EmailDeliveryOutcome =
  | {
      delivered: true;
      providerMessageId: string;
    }
  | {
      delivered: false;
      reason: "EMAIL_PROVIDER_NOT_CONFIGURED" | "PROVIDER_REJECTED";
      warningMessage: string;
    };

export function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function extractRecipientDomain(email: string): string {
  const atIndex = email.lastIndexOf("@");
  return atIndex >= 0 ? email.slice(atIndex + 1).toLowerCase() : "unknown";
}

export async function sendTransactionalEmail(
  input: SendTransactionalEmailInput,
  envOverrides?: {
    RESEND_API_KEY?: string;
    EMAIL_FROM?: string;
  },
): Promise<EmailDeliveryOutcome> {
  const apiKey = (
    envOverrides?.RESEND_API_KEY ?? process.env.RESEND_API_KEY
  )?.trim();
  const from = (envOverrides?.EMAIL_FROM ?? process.env.EMAIL_FROM)?.trim();

  if (!apiKey || !from) {
    const warningMessage =
      "Transactional email delivery is not configured (RESEND_API_KEY and EMAIL_FROM are required). No email was sent.";
    logger.warn("Email delivery skipped: Resend configuration missing", {
      code: "EMAIL_PROVIDER_NOT_CONFIGURED",
      category: input.category,
      recipientDomain: extractRecipientDomain(input.to),
      correlationId: input.correlationId,
    });

    return {
      delivered: false,
      reason: "EMAIL_PROVIDER_NOT_CONFIGURED",
      warningMessage,
    };
  }

  try {
    const resend = new Resend(apiKey);
    const response = await resend.emails.send({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });

    if (response.error || !response.data?.id) {
      const providerMessage =
        response.error?.message ?? "Unknown email provider rejection";
      logger.error("Resend rejected transactional email", {
        code: "EMAIL_PROVIDER_REJECTED",
        category: input.category,
        recipientDomain: extractRecipientDomain(input.to),
        providerErrorName: response.error?.name,
        providerErrorMessage: providerMessage,
        correlationId: input.correlationId,
      });

      return {
        delivered: false,
        reason: "PROVIDER_REJECTED",
        warningMessage:
          "The configured email service rejected delivery. Verify sender domain and RESEND_API_KEY configuration.",
      };
    }

    logger.info("Transactional email dispatched via Resend", {
      category: input.category,
      providerMessageId: response.data.id,
      recipientDomain: extractRecipientDomain(input.to),
      correlationId: input.correlationId,
    });

    return {
      delivered: true,
      providerMessageId: response.data.id,
    };
  } catch (error) {
    logger.error("Unexpected Resend transport failure", {
      code: "EMAIL_TRANSPORT_ERROR",
      category: input.category,
      recipientDomain: extractRecipientDomain(input.to),
      error,
      correlationId: input.correlationId,
    });

    return {
      delivered: false,
      reason: "PROVIDER_REJECTED",
      warningMessage:
        "Email delivery failed due to a transport error. Check server logs with the reference ID.",
    };
  }
}
