import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    correlationId: text("correlation_id").notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("activity_logs_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("activity_logs_org_action_idx").on(
      table.organizationId,
      table.action,
      table.createdAt,
    ),
    index("activity_logs_org_actor_idx").on(
      table.organizationId,
      table.actorUserId,
      table.createdAt,
    ),
    index("activity_logs_correlation_idx").on(table.correlationId),
  ],
);
