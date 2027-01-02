import type { NextRequest } from "next/server";
import { apiJsonError, apiJsonSuccess } from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { assertCronAuthorized } from "@/lib/cron-auth";
import { runExpiryMonitorJob } from "@/modules/subscriptions/service";

export async function POST(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    assertCronAuthorized(request);
    const summary = await runExpiryMonitorJob({ correlationId });
    return apiJsonSuccess(summary, correlationId);
  } catch (error) {
    return apiJsonError(error, correlationId, { job: "expiry-monitor" });
  }
}

// Supports legacy GET-based HTTP schedulers without coupling domain logic to Vercel Cron
export async function GET(request: NextRequest) {
  return POST(request);
}
