import { z } from "zod";
import { type DbExecutor, getDb } from "@/db/client";
import { ValidationError } from "@/lib/errors";
import type { OrganizationRole } from "@/db/schema";
import { assertRolePermission } from "@/modules/rbac/permissions";
import {
  type ActivityLogItem,
  insertActivityLog,
  queryOrganizationActivityLogs,
  type RecordActivityLogInput,
} from "./repository";

export const ACTIVITY_ACTIONS = [
  "auth.user_registered",
  "organization.created",
  "organization.updated",
  "organization.switched",
  "organization.base_currency_changed",
  "staff.invited",
  "staff.invitation_canceled",
  "staff.invitation_accepted",
  "staff.role_changed",
  "staff.member_removed",
  "exchange_rate.created",
  "settings.updated",
] as const;

export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

const filterSchema = z.object({
  search: z.string().trim().max(120).optional(),
  action: z.string().trim().max(80).optional(),
  actorUserId: z.string().trim().max(128).optional(),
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
      // If YYYY-MM-DD date string is passed, extend to end of UTC day
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        return new Date(`${v}T23:59:59.999Z`);
      }
      return new Date(v);
    }),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export async function recordActivity(
  input: RecordActivityLogInput,
  executor: DbExecutor = getDb(),
) {
  return insertActivityLog(input, executor);
}

export async function listActivityLogsForTenant(params: {
  organizationId: string;
  actorRole: OrganizationRole;
  rawFilters?: Record<string, unknown>;
  executor?: DbExecutor;
}): Promise<{
  items: ActivityLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  assertRolePermission(
    params.actorRole,
    { activity_logs: ["read"] },
    "Only organization owners and admins may view security and governance activity logs.",
  );

  const parsed = filterSchema.safeParse(params.rawFilters ?? {});
  if (!parsed.success) {
    throw new ValidationError("Invalid activity log filter parameters.");
  }

  if (
    parsed.data.dateFrom &&
    Number.isNaN(parsed.data.dateFrom.getTime())
  ) {
    throw new ValidationError("Invalid 'dateFrom' filter value.");
  }

  if (parsed.data.dateTo && Number.isNaN(parsed.data.dateTo.getTime())) {
    throw new ValidationError("Invalid 'dateTo' filter value.");
  }

  return queryOrganizationActivityLogs(
    {
      organizationId: params.organizationId,
      ...parsed.data,
    },
    params.executor ?? getDb(),
  );
}
