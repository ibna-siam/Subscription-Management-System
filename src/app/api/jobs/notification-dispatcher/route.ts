import type { NextRequest } from "next/server";
import { apiJsonError, apiJsonSuccess } from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { assertCronAuthorized } from "@/lib/cron-auth";
import { runNotificationDispatcherJob } from "@/modules/notifications/dispatcher";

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
