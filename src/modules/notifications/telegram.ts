import { logger } from "@/lib/logger";

export const TELEGRAM_MAX_TEXT_LENGTH = 4096;

export type TelegramSendOutcome =
  | {
      ok: true;
      messageId: string;
      statusCode: number;
    }
  | {
      ok: false;
      statusCode: number;
      retryable: boolean;
      retryAfterSeconds?: number;
      errorMessage: string;
      errorCode: string;
    };

export function truncateTelegramText(text: string): string {
  if (text.length <= TELEGRAM_MAX_TEXT_LENGTH) {
    return text;
  }
  return `${text.slice(0, TELEGRAM_MAX_TEXT_LENGTH - 3)}...`;
}

export function escapeTelegramHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function sendTelegramMessage(
  params: {
    chatId: string;
    text: string;
    parseMode?: "HTML";
    correlationId?: string;
  },
  envOverrides?: { TELEGRAM_BOT_TOKEN?: string },
): Promise<TelegramSendOutcome> {
  const token = (
    envOverrides?.TELEGRAM_BOT_TOKEN ?? process.env.TELEGRAM_BOT_TOKEN
  )?.trim();

  if (!token) {
    logger.warn("Telegram delivery skipped: bot token not configured", {
      code: "TELEGRAM_NOT_CONFIGURED",
      correlationId: params.correlationId,
    });
    return {
      ok: false,
      statusCode: 0,
      retryable: false,
      errorCode: "TELEGRAM_NOT_CONFIGURED",
      errorMessage:
        "TELEGRAM_BOT_TOKEN is not configured in this environment. No message was sent.",
    };
  }

  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  const payload = {
    chat_id: params.chatId,
    text: truncateTelegramText(params.text),
    ...(params.parseMode ? { parse_mode: params.parseMode } : {}),
  };

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
      parameters?: { retry_after?: number };
    } | null;

    if (response.ok && data?.ok && data.result?.message_id !== undefined) {
      return {
        ok: true,
        statusCode: response.status,
        messageId: String(data.result.message_id),
      };
    }

    const statusCode = response.status;
    const desc = data?.description ?? `Telegram API HTTP ${statusCode}`;

    if (statusCode === 429) {
      return {
        ok: false,
        statusCode,
        retryable: true,
        retryAfterSeconds: data?.parameters?.retry_after ?? 30,
        errorCode: "TELEGRAM_RATE_LIMITED",
        errorMessage: desc,
      };
    }

    // 403 (bot blocked) / 400 (chat not found) are permanent failures
    if (statusCode === 400 || statusCode === 403) {
      return {
        ok: false,
        statusCode,
        retryable: false,
        errorCode: statusCode === 403 ? "TELEGRAM_BLOCKED" : "TELEGRAM_BAD_CHAT",
        errorMessage: desc,
      };
    }

    return {
      ok: false,
      statusCode,
      retryable: statusCode >= 500,
      errorCode: "TELEGRAM_PROVIDER_ERROR",
      errorMessage: desc,
    };
  } catch (error) {
    // Never include the endpoint URL (which embeds the bot token) in logs/errors
    const safeMsg =
      error instanceof Error ? error.message.replace(token, "[REDACTED]") : "Network error";
    logger.error("Telegram transport failure", {
      code: "TELEGRAM_TRANSPORT_ERROR",
      errorMessage: safeMsg,
      correlationId: params.correlationId,
    });
    return {
      ok: false,
      statusCode: 0,
      retryable: true,
      errorCode: "TELEGRAM_TRANSPORT_ERROR",
      errorMessage: safeMsg,
    };
  }
}
