import { toNextJsHandler } from "better-auth/next-js";
import type { NextRequest } from "next/server";
import { apiJsonError } from "@/lib/api-response";
import { CORRELATION_HEADER, resolveCorrelationId } from "@/lib/correlation";
import { assertRateLimit } from "@/lib/rate-limit";
import { getAuth } from "@/modules/auth/server";

function getClientKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "local";
  return ip;
}

export async function GET(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    const handler = toNextJsHandler(getAuth());
    const response = await handler.GET(request);
    const clonedHeaders = new Headers(response.headers);
    clonedHeaders.set(CORRELATION_HEADER, correlationId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: clonedHeaders,
    });
  } catch (error) {
    return apiJsonError(error, correlationId, {
      module: "auth",
      method: "GET",
    });
  }
}

export async function POST(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    const pathname = request.nextUrl.pathname;
    const isSensitiveAuthMutation =
      pathname.endsWith("/sign-in/email") ||
      pathname.endsWith("/sign-up/email") ||
      pathname.endsWith("/forget-password") ||
      pathname.endsWith("/request-password-reset") ||
      pathname.endsWith("/reset-password") ||
      pathname.endsWith("/send-verification-email");

    if (isSensitiveAuthMutation) {
      assertRateLimit({
        key: `auth:${pathname}:${getClientKey(request)}`,
        limit: 15,
        windowMs: 60_000,
      });
    }

    const handler = toNextJsHandler(getAuth());
    const response = await handler.POST(request);
    const clonedHeaders = new Headers(response.headers);
    clonedHeaders.set(CORRELATION_HEADER, correlationId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: clonedHeaders,
    });
  } catch (error) {
    return apiJsonError(error, correlationId, {
      module: "auth",
      method: "POST",
    });
  }
}
