import crypto from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import { customers, type OrganizationRole } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { isValidTimezone } from "@/lib/timezones";
import { recordActivity } from "@/modules/activity-logs/service";
import { getCurrencyMetadata } from "@/modules/currency";
import { assertRolePermission } from "@/modules/rbac/permissions";
import {
  findDuplicateCustomersRepo,
  getCustomerByIdRepo,
  getCustomerHistoryRepo,
  listCustomersRepo,
} from "./repository";

const optionalTrimmed = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => (v && v.length > 0 ? v : null));

export const customerInputSchema = z.object({
  customerCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(32)
    .optional()
    .or(z.literal("")),
  displayName: z
    .string()
    .trim()
    .min(2, "Customer name must be at least 2 characters.")
    .max(120),
  companyName: optionalTrimmed,
  email: z
    .string()
    .trim()
    .email("Provide a valid email address.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v.toLowerCase() : null)),
  phone: optionalTrimmed,
  address: optionalTrimmed,
  billingCurrency: optionalTrimmed,
  timezone: optionalTrimmed,
  telegramUsername: optionalTrimmed,
  telegramOptIn: z.boolean().default(true),
  emailOptIn: z.boolean().default(true),
  notes: optionalTrimmed,
});

function formatZodErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    out[key] = [...(out[key] ?? []), issue.message];
  }
  return out;
}

function generateCustomerCode(): string {
  return `CUS-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export async function createCustomer(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { customers: ["create"] });

  const parsed = customerInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      "Please review the customer fields.",
      formatZodErrors(parsed.error),
    );
  }

  const data = parsed.data;
  if (!data.email && !data.phone && !data.telegramUsername) {
    throw new ValidationError(
      "Provide at least one contact method (email, phone, or Telegram username).",
    );
  }
  if (data.billingCurrency) {
    getCurrencyMetadata(data.billingCurrency);
  }
  if (data.timezone && !isValidTimezone(data.timezone)) {
    throw new ValidationError("Invalid IANA timezone selected.");
  }

  const code = data.customerCode || generateCustomerCode();

  try {
    return await withTransaction(async (tx) => {
      const duplicates = await findDuplicateCustomersRepo(
        {
          organizationId: params.organizationId,
          email: data.email,
          phone: data.phone,
        },
        tx,
      );

      const now = new Date();
      const [created] = await tx
        .insert(customers)
        .values({
          organizationId: params.organizationId,
          customerCode: code,
          displayName: data.displayName,
          companyName: data.companyName,
          email: data.email,
          phone: data.phone,
          address: data.address,
          billingCurrency: data.billingCurrency
            ? data.billingCurrency.toUpperCase()
            : null,
          timezone: data.timezone,
          telegramUsername: data.telegramUsername
            ? data.telegramUsername.replace(/^@/, "")
            : null,
          telegramOptIn: data.telegramOptIn,
          emailOptIn: data.emailOptIn,
          notes: data.notes,
          status: "active",
          isArchived: false,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "customer.created",
          entityType: "customer",
          entityId: created!.id,
          correlationId: params.correlationId,
          metadata: {
            customerCode: created!.customerCode,
            displayName: created!.displayName,
            duplicateWarningCount: duplicates.length,
          },
        },
        tx,
      );

      return { customer: created!, duplicateWarnings: duplicates };
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg.includes("customers_org_code_uq") || msg.includes("duplicate key")) {
      throw new ConflictError(`Customer code '${code}' already exists in this organization.`);
    }
    throw error;
  }
}

export async function updateCustomer(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  customerId: string;
  input: unknown;
}) {
  assertRolePermission(params.actorRole, { customers: ["update"] });

  const parsed = customerInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      "Please review the customer fields.",
      formatZodErrors(parsed.error),
    );
  }

  const data = parsed.data;
  if (data.billingCurrency) {
    getCurrencyMetadata(data.billingCurrency);
  }
  if (data.timezone && !isValidTimezone(data.timezone)) {
    throw new ValidationError("Invalid IANA timezone selected.");
  }

  return withTransaction(async (tx) => {
    const existing = await getCustomerByIdRepo(
      params.organizationId,
      params.customerId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Customer not found in this organization.");
    }

    const duplicates = await findDuplicateCustomersRepo(
      {
        organizationId: params.organizationId,
        email: data.email,
        phone: data.phone,
        excludeCustomerId: existing.id,
      },
      tx,
    );

    const [updated] = await tx
      .update(customers)
      .set({
        displayName: data.displayName,
        companyName: data.companyName,
        email: data.email,
        phone: data.phone,
        address: data.address,
        billingCurrency: data.billingCurrency
          ? data.billingCurrency.toUpperCase()
          : null,
        timezone: data.timezone,
        telegramUsername: data.telegramUsername
          ? data.telegramUsername.replace(/^@/, "")
          : null,
        telegramOptIn: data.telegramOptIn,
        emailOptIn: data.emailOptIn,
        notes: data.notes,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(customers.organizationId, params.organizationId),
          eq(customers.id, existing.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "customer.updated",
        entityType: "customer",
        entityId: existing.id,
        correlationId: params.correlationId,
        metadata: {
          customerCode: existing.customerCode,
          displayName: updated!.displayName,
        },
      },
      tx,
    );

    return { customer: updated!, duplicateWarnings: duplicates };
  });
}

export async function setCustomerArchived(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  customerId: string;
  archived: boolean;
}) {
  assertRolePermission(params.actorRole, { customers: ["archive"] });

  return withTransaction(async (tx) => {
    const existing = await getCustomerByIdRepo(
      params.organizationId,
      params.customerId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Customer not found in this organization.");
    }

    const [updated] = await tx
      .update(customers)
      .set({
        isArchived: params.archived,
        status: params.archived ? "archived" : "active",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(customers.organizationId, params.organizationId),
          eq(customers.id, existing.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: params.archived ? "customer.archived" : "customer.restored",
        entityType: "customer",
        entityId: existing.id,
        correlationId: params.correlationId,
        metadata: { customerCode: existing.customerCode },
      },
      tx,
    );

    return updated!;
  });
}

/**
 * Generates a single-use, 48-hour expiring Telegram deep-link token.
 * ONLY the SHA-256 hash is stored in the database; the raw token is returned ONCE
 * to the authorized operator and NEVER logged.
 */
export async function generateTelegramLinkToken(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  customerId: string;
  botUsername?: string;
}) {
  assertRolePermission(params.actorRole, { customers: ["update"] });

  const rawToken = crypto.randomBytes(24).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

  await withTransaction(async (tx) => {
    const existing = await getCustomerByIdRepo(
      params.organizationId,
      params.customerId,
      tx,
    );
    if (!existing) {
      throw new NotFoundError("Customer not found in this organization.");
    }

    await tx
      .update(customers)
      .set({
        telegramLinkTokenHash: tokenHash,
        telegramTokenExpiresAt: expiresAt,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(customers.organizationId, params.organizationId),
          eq(customers.id, existing.id),
        ),
      );

    await recordActivity(
      {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        action: "customer.telegram_link_generated",
        entityType: "customer",
        entityId: existing.id,
        correlationId: params.correlationId,
        // Never log raw token or hash!
        metadata: {
          customerCode: existing.customerCode,
          expiresAt: expiresAt.toISOString(),
        },
      },
      tx,
    );
  });

  const handle = (params.botUsername ?? process.env.TELEGRAM_BOT_USERNAME ?? "")
    .trim()
    .replace(/^@/, "");
  return {
    token: rawToken,
    expiresAt,
    deepLinkUrl: handle
      ? `https://t.me/${handle}?start=${encodeURIComponent(rawToken)}`
      : null,
  };
}

/**
 * Consumes a `/start <token>` Telegram link payload safely inside a transaction.
 */
export async function bindTelegramChatByLinkToken(params: {
  rawToken: string;
  chatId: string;
  telegramUsername?: string | null;
  correlationId: string;
}) {
  const trimmed = params.rawToken.trim();
  if (trimmed.length < 16 || trimmed.length > 128) {
    return null;
  }

  const tokenHash = sha256Hex(trimmed);
  const now = new Date();

  return withTransaction(async (tx) => {
    const [match] = await tx
      .select({
        id: customers.id,
        organizationId: customers.organizationId,
        displayName: customers.displayName,
        customerCode: customers.customerCode,
      })
      .from(customers)
      .where(
        and(
          eq(customers.telegramLinkTokenHash, tokenHash),
          gt(customers.telegramTokenExpiresAt, now),
        ),
      )
      .limit(1);

    if (!match) {
      return null;
    }

    await tx
      .update(customers)
      .set({
        telegramChatId: params.chatId,
        telegramUsername: params.telegramUsername
          ? params.telegramUsername.replace(/^@/, "")
          : undefined,
        telegramLinkedAt: now,
        telegramLinkTokenHash: null,
        telegramTokenExpiresAt: null,
        telegramOptIn: true,
        updatedAt: now,
      })
      .where(
        and(
          eq(customers.organizationId, match.organizationId),
          eq(customers.id, match.id),
        ),
      );

    await recordActivity(
      {
        organizationId: match.organizationId,
        actorUserId: null,
        action: "customer.telegram_linked",
        entityType: "customer",
        entityId: match.id,
        correlationId: params.correlationId,
        metadata: {
          customerCode: match.customerCode,
        },
      },
      tx,
    );

    return match;
  });
}

export async function listCustomersForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  search?: string;
  status?: "active" | "inactive" | "archived" | "all";
  includeArchived?: boolean;
  sortBy?: "name" | "created_at" | "code";
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { customers: ["read"] });
  return listCustomersRepo(params, params.executor ?? getDb());
}

export async function getCustomerDetailForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  customerId: string;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { customers: ["read"] });
  const executor = params.executor ?? getDb();
  const customer = await getCustomerByIdRepo(
    params.organizationId,
    params.customerId,
    executor,
  );
  if (!customer) {
    throw new NotFoundError("Customer not found in this organization.");
  }
  const history = await getCustomerHistoryRepo(
    params.organizationId,
    customer.id,
    executor,
  );
  return { customer, history };
}
