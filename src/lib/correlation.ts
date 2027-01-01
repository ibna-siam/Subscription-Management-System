import crypto from "node:crypto";

const SAFE_CORRELATION_ID = /^[A-Za-z0-9._-]{8,128}$/;

export const CORRELATION_HEADER = "x-correlation-id";

export function generateCorrelationId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, "")}`;
}

export function resolveCorrelationId(
  headers?: Headers | Record<string, string | undefined> | null,
): string {
  if (!headers) {
    return generateCorrelationId();
  }

  let candidate: string | null | undefined;
  if (headers instanceof Headers) {
    candidate =
      headers.get(CORRELATION_HEADER) ?? headers.get("x-request-id");
  } else {
    candidate =
      headers[CORRELATION_HEADER] ??
      headers["X-Correlation-Id"] ??
      headers["x-request-id"];
  }

  if (candidate && SAFE_CORRELATION_ID.test(candidate.trim())) {
    return candidate.trim();
  }

  return generateCorrelationId();
}
