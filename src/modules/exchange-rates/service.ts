import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import type { OrganizationRole } from "@/db/schema";
import { ConflictError, ValidationError } from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import {
  getCurrencyMetadata,
  parseExchangeRate,
} from "@/modules/currency";
import { assertRolePermission } from "@/modules/rbac/permissions";
import {
  type ExchangeRateLedgerItem,
  findLatestEffectiveRate,
  insertExchangeRateRow,
  queryExchangeRateRows,
} from "./repository";

export const RATE_SOURCES = [
  "manual",
  "central_bank_reference",
  "treasury_desk",
  "correction_entry",
] as const;

const createRateSchema = z.object({
  baseCurrency: z.string().trim().min(3).max(3),
  quoteCurrency: z.string().trim().min(3).max(3),
  rate: z.string().trim().min(1).max(32),
  effectiveAt: z.union([z.string().trim().min(1), z.date()]),
  rateSource: z.enum(RATE_SOURCES).default("manual"),
  notes: z
    .string()
    .trim()
    .max(500, "Notes must be 500 characters or fewer.")
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

const listRatesFilterSchema = z.object({
  currency: z.string().trim().optional(),
  baseCurrency: z.string().trim().optional(),
  quoteCurrency: z.string().trim().optional(),
  dateFrom: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? new Date(v) : undefined)),
  dateTo: z
    .string()
    .trim()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        return new Date(`${v}T23:59:59.999Z`);
      }
      return new Date(v);
    }),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function addExchangeRateEntry(params: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrganizationRole;
  correlationId: string;
  input: unknown;
}) {
  assertRolePermission(
    params.actorRole,
    { settings: ["manage_currency"] },
    "You do not have permission to record exchange rates in this organization.",
  );

  const parsed = createRateSchema.safeParse(params.input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "form";
      fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
    }
    throw new ValidationError("Please correct the exchange rate fields.", fieldErrors);
  }

  const baseMeta = getCurrencyMetadata(parsed.data.baseCurrency);
  const quoteMeta = getCurrencyMetadata(parsed.data.quoteCurrency);

  if (baseMeta.code === quoteMeta.code) {
    throw new ValidationError(
      "Base currency and quote currency must be different currencies.",
      { quoteCurrency: ["Select a quote currency different from the base currency."] },
    );
  }

  const { canonicalRate } = parseExchangeRate(parsed.data.rate);

  const effectiveAt =
    parsed.data.effectiveAt instanceof Date
      ? parsed.data.effectiveAt
      : new Date(parsed.data.effectiveAt);

  if (Number.isNaN(effectiveAt.getTime())) {
    throw new ValidationError("Invalid effective date/time.", {
      effectiveAt: ["Provide a valid effective timestamp."],
    });
  }

  try {
    return await withTransaction(async (tx) => {
      const created = await insertExchangeRateRow(
        {
          organizationId: params.organizationId,
          baseCurrency: baseMeta.code,
          quoteCurrency: quoteMeta.code,
          canonicalRate,
          effectiveAt,
          rateSource: parsed.data.rateSource,
          notes: parsed.data.notes,
          createdBy: params.actorUserId,
        },
        tx,
      );

      await recordActivity(
        {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          action: "exchange_rate.created",
          entityType: "exchange_rate",
          entityId: created.id,
          correlationId: params.correlationId,
          metadata: {
            baseCurrency: created.baseCurrency,
            quoteCurrency: created.quoteCurrency,
            rate: created.rate,
            effectiveAt: created.effectiveAt.toISOString(),
            rateSource: created.rateSource,
          },
        },
        tx,
      );

      return created;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (
      message.includes("exchange_rates_org_pair_effective_uq") ||
      message.includes("duplicate key")
    ) {
      throw new ConflictError(
        `An exchange rate for ${baseMeta.code}/${quoteMeta.code} at that exact effective timestamp already exists. Record a new effective timestamp to append a correction.`,
      );
    }
    throw error;
  }
}

export async function listExchangeRatesForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  rawFilters?: Record<string, unknown>;
  executor?: DbExecutor;
}): Promise<{
  items: ExchangeRateLedgerItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  assertRolePermission(params.actorRole, { organization: ["read"] });

  const parsed = listRatesFilterSchema.safeParse(params.rawFilters ?? {});
  if (!parsed.success) {
    throw new ValidationError("Invalid exchange rate filter parameters.");
  }

  if (parsed.data.currency?.trim()) {
    getCurrencyMetadata(parsed.data.currency);
  }
  if (parsed.data.baseCurrency?.trim()) {
    getCurrencyMetadata(parsed.data.baseCurrency);
  }
  if (parsed.data.quoteCurrency?.trim()) {
    getCurrencyMetadata(parsed.data.quoteCurrency);
  }
  if (parsed.data.dateFrom && Number.isNaN(parsed.data.dateFrom.getTime())) {
    throw new ValidationError("Invalid 'dateFrom' filter value.");
  }
  if (parsed.data.dateTo && Number.isNaN(parsed.data.dateTo.getTime())) {
    throw new ValidationError("Invalid 'dateTo' filter value.");
  }

  return queryExchangeRateRows(
    {
      organizationId: params.organizationId,
      currency: parsed.data.currency?.trim() || undefined,
      baseCurrency: parsed.data.baseCurrency?.trim() || undefined,
      quoteCurrency: parsed.data.quoteCurrency?.trim() || undefined,
      dateFrom: parsed.data.dateFrom,
      dateTo: parsed.data.dateTo,
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
    },
    params.executor ?? getDb(),
  );
}

export async function resolveEffectiveExchangeRateForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  baseCurrency: string;
  quoteCurrency: string;
  asOf?: Date;
  executor?: DbExecutor;
}) {
  assertRolePermission(params.actorRole, { organization: ["read"] });
  const baseMeta = getCurrencyMetadata(params.baseCurrency);
  const quoteMeta = getCurrencyMetadata(params.quoteCurrency);

  return findLatestEffectiveRate(
    {
      organizationId: params.organizationId,
      baseCurrency: baseMeta.code,
      quoteCurrency: quoteMeta.code,
      asOf: params.asOf,
    },
    params.executor ?? getDb(),
  );
}
