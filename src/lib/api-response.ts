import { NextResponse } from "next/server";
import { CORRELATION_HEADER } from "./correlation";
import { type SafeErrorPayload, toSafeErrorPayload } from "./errors";
import { logger } from "./logger";

export type ActionResult<T> =
  | {
      ok: true;
      data: T;
      correlationId: string;
      warning?: string;
    }
  | {
      ok: false;
      error: SafeErrorPayload;
    };

export function actionSuccess<T>(
  data: T,
  correlationId: string,
  warning?: string,
): ActionResult<T> {
  return {
    ok: true,
    data,
    correlationId,
    ...(warning ? { warning } : {}),
  };
}

export function actionFailure(
  error: unknown,
  correlationId: string,
  logContext?: Record<string, unknown>,
): ActionResult<never> {
  const { statusCode, payload } = toSafeErrorPayload(error, correlationId);
  if (statusCode >= 500) {
    logger.error("Unhandled server action error", {
      correlationId,
      error,
      ...logContext,
    });
  } else {
    logger.warn("Handled server action rejection", {
      correlationId,
      code: payload.code,
      statusCode,
      ...logContext,
    });
  }
  return {
    ok: false,
    error: payload,
  };
}

export function apiJsonSuccess<T>(
  data: T,
  correlationId: string,
  status = 200,
): NextResponse {
  return NextResponse.json(
    { ok: true, data, correlationId },
    {
      status,
      headers: { [CORRELATION_HEADER]: correlationId },
    },
  );
}

export function apiJsonError(
  error: unknown,
  correlationId: string,
  logContext?: Record<string, unknown>,
): NextResponse {
  const { statusCode, payload } = toSafeErrorPayload(error, correlationId);
  if (statusCode >= 500) {
    logger.error("Unhandled API route error", {
      correlationId,
      error,
      ...logContext,
    });
  }
  return NextResponse.json(
    { ok: false, error: payload },
    {
      status: statusCode,
      headers: { [CORRELATION_HEADER]: correlationId },
    },
  );
}
