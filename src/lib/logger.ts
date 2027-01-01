import { redactSensitiveData } from "./redact";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContext {
  correlationId?: string;
  organizationId?: string | null;
  actorUserId?: string | null;
  module?: string;
  [key: string]: unknown;
}

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  service: "subscription-management-system";
  context: Record<string, unknown>;
}

export function formatLogEntry(
  level: LogLevel,
  message: string,
  context: LogContext = {},
): StructuredLogEntry {
  return {
    timestamp: new Date().toISOString(),
    level,
    message: redactSensitiveData(message),
    service: "subscription-management-system",
    context: redactSensitiveData(context) as Record<string, unknown>,
  };
}

function writeLog(level: LogLevel, message: string, context?: LogContext) {
  if (process.env.NODE_ENV === "test" && process.env.LOG_IN_TESTS !== "true") {
    return;
  }

  const entry = formatLogEntry(level, message, context);
  const serialized = JSON.stringify(entry);

  if (level === "error") {
    console.error(serialized);
  } else if (level === "warn") {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

export const logger = {
  debug(message: string, context?: LogContext) {
    if (process.env.NODE_ENV === "development") {
      writeLog("debug", message, context);
    }
  },
  info(message: string, context?: LogContext) {
    writeLog("info", message, context);
  },
  warn(message: string, context?: LogContext) {
    writeLog("warn", message, context);
  },
  error(message: string, context?: LogContext) {
    writeLog("error", message, context);
  },
};
