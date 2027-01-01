import { z } from "zod";
import { ConfigurationError } from "./errors";

const optionalNonEmpty = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

export const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DATABASE_URL: z
      .string()
      .trim()
      .min(1, "DATABASE_URL is required")
      .refine(
        (url) =>
          url.startsWith("postgres://") || url.startsWith("postgresql://"),
        "DATABASE_URL must be a valid PostgreSQL connection string",
      ),
    DATABASE_URL_UNPOOLED: optionalNonEmpty.refine(
      (url) =>
        !url ||
        url.startsWith("postgres://") ||
        url.startsWith("postgresql://"),
      "DATABASE_URL_UNPOOLED must be a valid PostgreSQL connection string when set",
    ),
    BETTER_AUTH_SECRET: z
      .string()
      .trim()
      .min(
        32,
        "BETTER_AUTH_SECRET must be at least 32 characters for cryptographic safety",
      ),
    BETTER_AUTH_URL: z
      .string()
      .trim()
      .url("BETTER_AUTH_URL must be a valid URL")
      .default("http://localhost:3000"),
    APPLICATION_URL: z
      .string()
      .trim()
      .url("APPLICATION_URL must be a valid URL")
      .default("http://localhost:3000"),
    RESEND_API_KEY: optionalNonEmpty,
    EMAIL_FROM: optionalNonEmpty,
    RESEND_WEBHOOK_SECRET: optionalNonEmpty,
    TELEGRAM_BOT_TOKEN: optionalNonEmpty,
    TELEGRAM_BOT_USERNAME: optionalNonEmpty,
    TELEGRAM_WEBHOOK_SECRET: optionalNonEmpty,
    CRON_SECRET: optionalNonEmpty.refine(
      (val) => !val || val.length >= 16,
      "CRON_SECRET must be at least 16 characters when configured",
    ),
    DEV_PREVIEW_MODE: optionalNonEmpty,
  })
  .superRefine((env, ctx) => {
    for (const key of Object.keys(process.env)) {
      if (
        key.startsWith("NEXT_PUBLIC_") &&
        /SECRET|PASSWORD|DATABASE_URL|API_KEY|TOKEN/i.test(key)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Forbidden public environment variable detected (${key}): secrets must never be exposed via NEXT_PUBLIC_*`,
        });
      }
    }

    if (Boolean(env.RESEND_API_KEY) !== Boolean(env.EMAIL_FROM)) {
      // Allowed with structured warning at send time, not fatal boot failure
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(
  raw: Record<string, string | undefined>,
): ServerEnv {
  for (const key of Object.keys(raw)) {
    if (
      key.startsWith("NEXT_PUBLIC_") &&
      /SECRET|PASSWORD|DATABASE_URL|API_KEY|TOKEN/i.test(key) &&
      raw[key]
    ) {
      throw new ConfigurationError(
        `Security violation: secret-bearing NEXT_PUBLIC variable (${key}) is prohibited.`,
      );
    }
  }

  const parsed = serverEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new ConfigurationError(`Invalid server environment: ${issues}`);
  }
  return parsed.data;
}

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv && process.env.NODE_ENV !== "test") {
    return cachedEnv;
  }
  cachedEnv = parseServerEnv(process.env);
  return cachedEnv;
}

export function resetServerEnvCache(): void {
  cachedEnv = null;
}

export function isEmailDeliveryConfigured(
  raw: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(raw.RESEND_API_KEY?.trim() && raw.EMAIL_FROM?.trim());
}

export function isTelegramConfigured(
  raw: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(raw.TELEGRAM_BOT_TOKEN?.trim());
}

export function isDevPreviewEnabled(
  raw: Record<string, string | undefined> = process.env,
): boolean {
  return (
    raw.NODE_ENV !== "production" &&
    (raw.DEV_PREVIEW_MODE === "true" || raw.DEV_PREVIEW_MODE === "1")
  );
}
