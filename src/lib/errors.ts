export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "CONFIGURATION_ERROR"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly fieldErrors?: Record<string, string[]>;
  public readonly exposeMessage: boolean;

  constructor(options: {
    message: string;
    code: ErrorCode;
    statusCode: number;
    fieldErrors?: Record<string, string[]>;
    exposeMessage?: boolean;
    cause?: unknown;
  }) {
    super(options.message, options.cause ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.fieldErrors = options.fieldErrors;
    this.exposeMessage = options.exposeMessage ?? true;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, fieldErrors?: Record<string, string[]>) {
    super({
      message,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      fieldErrors,
    });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication is required to perform this action.") {
    super({
      message,
      code: "UNAUTHORIZED",
      statusCode: 401,
    });
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "You do not have permission to perform this action in this organization.",
  ) {
    super({
      message,
      code: "FORBIDDEN",
      statusCode: 403,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(message = "The requested record could not be found.") {
    super({
      message,
      code: "NOT_FOUND",
      statusCode: 404,
    });
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super({
      message,
      code: "CONFLICT",
      statusCode: 409,
    });
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(
    retryAfterSeconds = 60,
    message = "Too many requests. Please wait before trying again.",
  ) {
    super({
      message,
      code: "RATE_LIMITED",
      statusCode: 429,
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class ConfigurationError extends AppError {
  constructor(message: string) {
    super({
      message,
      code: "CONFIGURATION_ERROR",
      statusCode: 503,
      exposeMessage: false,
    });
  }
}

export interface SafeErrorPayload {
  code: ErrorCode;
  message: string;
  correlationId: string;
  fieldErrors?: Record<string, string[]>;
}

export function toSafeErrorPayload(
  error: unknown,
  correlationId: string,
): { statusCode: number; payload: SafeErrorPayload } {
  if (error instanceof AppError) {
    return {
      statusCode: error.statusCode,
      payload: {
        code: error.code,
        message: error.exposeMessage
          ? error.message
          : "A server configuration issue prevented completing this request.",
        correlationId,
        ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
      },
    };
  }

  return {
    statusCode: 500,
    payload: {
      code: "INTERNAL_ERROR",
      message:
        "The server could not complete your request due to an internal fault. Retry in a moment, or share the reference ID with your administrator if it persists.",
      correlationId,
    },
  };
}
