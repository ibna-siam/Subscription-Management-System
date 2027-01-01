import { and, count, desc, eq, gte, ilike, lte, or } from "drizzle-orm";
import { type DbExecutor, getDb } from "@/db/client";
import { activityLogs, user } from "@/db/schema";
import { redactSensitiveData } from "@/lib/redact";

export interface RecordActivityLogInput {
  organizationId: string | null;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  correlationId: string;
  metadata?: Record<string, unknown>;
}

export interface ActivityLogFilterInput {
  organizationId: string;
  search?: string;
  action?: string;
  actorUserId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  page?: number;
  pageSize?: number;
}

export interface ActivityLogItem {
  id: string;
  organizationId: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string;
  correlationId: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

/**
 * Append-only audit repository.
 * Exposes ONLY insert and read methods — never update or delete.
 */
export async function insertActivityLog(
  input: RecordActivityLogInput,
  executor: DbExecutor = getDb(),
) {
  const safeMetadata = redactSensitiveData(input.metadata ?? {});

  const [created] = await executor
    .insert(activityLogs)
    .values({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: input.action.trim(),
      entityType: input.entityType.trim(),
      entityId: input.entityId.trim(),
      correlationId: input.correlationId.trim(),
      metadata: safeMetadata,
    })
    .returning();

  return created!;
}

export async function queryOrganizationActivityLogs(
  filter: ActivityLogFilterInput,
  executor: DbExecutor = getDb(),
): Promise<{
  items: ActivityLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const conditions = [eq(activityLogs.organizationId, filter.organizationId)];

  if (filter.action?.trim()) {
    conditions.push(eq(activityLogs.action, filter.action.trim()));
  }

  if (filter.actorUserId?.trim()) {
    conditions.push(eq(activityLogs.actorUserId, filter.actorUserId.trim()));
  }

  if (filter.dateFrom) {
    conditions.push(gte(activityLogs.createdAt, filter.dateFrom));
  }

  if (filter.dateTo) {
    conditions.push(lte(activityLogs.createdAt, filter.dateTo));
  }

  if (filter.search?.trim()) {
    const pattern = `%${filter.search.trim()}%`;
    conditions.push(
      or(
        ilike(activityLogs.action, pattern),
        ilike(activityLogs.entityType, pattern),
        ilike(activityLogs.entityId, pattern),
        ilike(activityLogs.correlationId, pattern),
        ilike(user.name, pattern),
        ilike(user.email, pattern),
      )!,
    );
  }

  const whereClause = and(...conditions);

  const [countRow] = await executor
    .select({ value: count() })
    .from(activityLogs)
    .leftJoin(user, eq(activityLogs.actorUserId, user.id))
    .where(whereClause);

  const total = Number(countRow?.value ?? 0);

  const rows = await executor
    .select({
      id: activityLogs.id,
      organizationId: activityLogs.organizationId,
      actorUserId: activityLogs.actorUserId,
      actorName: user.name,
      actorEmail: user.email,
      action: activityLogs.action,
      entityType: activityLogs.entityType,
      entityId: activityLogs.entityId,
      correlationId: activityLogs.correlationId,
      metadata: activityLogs.metadata,
      createdAt: activityLogs.createdAt,
    })
    .from(activityLogs)
    .leftJoin(user, eq(activityLogs.actorUserId, user.id))
    .where(whereClause)
    .orderBy(desc(activityLogs.createdAt))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
