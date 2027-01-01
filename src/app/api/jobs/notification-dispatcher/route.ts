import type { NextRequest } from "next/server";
import { apiJsonError, apiJsonSuccess } from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { timingSafeSecretEqual } from "@/lib/crypto";
import { UnauthorizedError } from "@/lib/errors";
import { runNotificationDispatcherJob } from "@/modules/notifications/dispatcher";

function assertCronAuthorized(request: NextRequest) {
  const expected = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (!expected || !timingSafeSecretEqual(bearerToken, expected)) {
    throw new UnauthorizedError("Invalid or missing CRON_SECRET bearer token.");
  }
}

export async function POST(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    assertCronAuthorized(request);
    const summary = await runNotificationDispatcherJob({
      correlationId,
      batchSize: 25,
    });
    return apiJsonSuccess(summary, correlationId);
  } catch (error) {
    return apiJsonError(error, correlationId, {
      job: "notification-dispatcher",
    });
  }
}

export async function GET(request: NextRequest) {
  return POST(request);
}
