import type { NextRequest } from "next/server";
import { apiJsonError, apiJsonSuccess } from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { timingSafeSecretEqual } from "@/lib/crypto";
import { UnauthorizedError } from "@/lib/errors";
import { bindTelegramChatByLinkToken } from "@/modules/customers/service";
import { sendTelegramMessage } from "@/modules/notifications/telegram";

export async function POST(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    const incomingSecret = request.headers.get(
      "x-telegram-bot-api-secret-token",
    );

    if (!expectedSecret || !timingSafeSecretEqual(incomingSecret, expectedSecret)) {
      throw new UnauthorizedError("Invalid Telegram webhook secret token.");
    }

    const update = (await request.json().catch(() => ({}))) as {
      message?: {
        text?: string;
        chat?: { id?: number | string; username?: string };
      };
    };

    const text = update.message?.text?.trim() ?? "";
    const chatId = update.message?.chat?.id
      ? String(update.message.chat.id)
      : null;

    if (chatId && text.startsWith("/start ")) {
      const token = text.slice("/start ".length).trim();
      const linked = await bindTelegramChatByLinkToken({
        rawToken: token,
        chatId,
        telegramUsername: update.message?.chat?.username ?? null,
        correlationId,
      });

      if (linked) {
        await sendTelegramMessage({
          chatId,
          text: `Chat reference linked for ${linked.displayName}. Automated customer notifications are disabled; your provider will contact you directly for renewals.`,
          correlationId,
        });
        return apiJsonSuccess({ linked: true, customerId: linked.id }, correlationId);
      }

      await sendTelegramMessage({
        chatId,
        text: "This linking token is invalid or expired. Request a new Telegram link from your subscription provider.",
        correlationId,
      });
      return apiJsonSuccess({ linked: false }, correlationId);
    }

    return apiJsonSuccess({ received: true }, correlationId);
  } catch (error) {
    return apiJsonError(error, correlationId, { webhook: "telegram" });
  }
}
