import type { NextRequest } from "next/server";
import { timingSafeSecretEqual } from "./crypto";
import { UnauthorizedError } from "./errors";

export function assertCronAuthorized(request: NextRequest): void {
  const expected = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (!expected || !timingSafeSecretEqual(bearerToken, expected)) {
    throw new UnauthorizedError("Invalid or missing CRON_SECRET bearer token.");
  }
}
