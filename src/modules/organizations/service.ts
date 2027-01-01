import crypto from "node:crypto";
import { and, count, desc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  exchangeRates,
  invitation,
  member,
  organization,
  type OrganizationRole,
  session,
} from "@/db/schema";
import { isEmailDeliveryConfigured } from "@/lib/env";
import {
  ConflictError,
  ForbiddenError,
  ValidationError,
} from "@/lib/errors";
import { isValidTimezone } from "@/lib/timezones";
import {
  listActivityLogsForTenant,
  recordActivity,
} from "@/modules/activity-logs/service";
import { getCurrencyMetadata } from "@/modules/currency";
import {
  assertRolePermission,
  hasRolePermission,
  isOrganizationRole,
} from "@/modules/rbac/permissions";
import type { TenantContext } from "./context";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugifyOrganizationName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export const createOrganizationInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Organization name must be at least 2 characters.")
    .max(100, "Organization name must be 100 characters or fewer."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Slug must be at least 2 characters.")
    .max(48, "Slug must be 48 characters or fewer.")
    .regex(
      SLUG_REGEX,
      "Slug may contain only lowercase letters, digits, and single hyphens.",
    ),
  baseCurrency: z.string().trim().min(3).max(3),
  timezone: z.string().trim().min(1, "Timezone is required.").max(80),
  logo: z
    .string()
    .trim()
    .url("Logo must be a valid HTTPS/HTTP URL.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : null)),
  contactEmail: z
    .string()
    .trim()
    .email("Provide a valid business contact email.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v.toLowerCase() : null)),
  contactPhone: z
    .string()
    .trim()
    .max(40, "Phone number must be 40 characters or fewer.")
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  contactAddress: z
    .string()
    .trim()
    .max(300, "Address must be 300 characters or fewer.")
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const updateOrganizationSettingsSchema = createOrganizationInputSchema.omit({
  slug: true,
});

function formatZodIssues(error: z.ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
  }
  return fieldErrors;
}

/**
 * Base Currency Lock Policy Boundary:
 * - Before the first posted financial transaction (`baseCurrencyLockedAt === null`): change allowed for `owner` / `admin`.
 * - After the first posted financial transaction (`baseCurrencyLockedAt !== null`): permanently locked.
 */
export function isBaseCurrencyLocked(
  org: Pick<typeof organization.$inferSelect, "baseCurrencyLockedAt">,
): boolean {
  return org.baseCurrencyLockedAt !== null;
}

export function assertBaseCurrencyChangeAllowed(
  org: Pick<
    typeof organization.$inferSelect,
    "baseCurrency" | "baseCurrencyLockedAt"
  >,
  requestedCurrency: string,
): void {
  const normalizedRequested = getCurrencyMetadata(requestedCurrency).code;
  if (
    normalizedRequested !== org.baseCurrency &&
    isBaseCurrencyLocked(org)
  ) {
    throw new ConflictError(
      `Base currency (${org.baseCurrency}) is locked because financial transactions have been posted for this organization.`,
    );
  }
}

export interface UserOrganizationSummary {
  organization: typeof organization.$inferSelect;
  role: OrganizationRole;
  membershipId: string;
}

export async function listUserOrganizations(
  userId: string,
  executor: DbExecutor = getDb(),
): Promise<UserOrganizationSummary[]> {
  const rows = await executor
    .select({
      org: organization,
      role: member.role,
      membershipId: member.id,
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.userId, userId))
    .orderBy(desc(organization.createdAt));

  return rows
    .filter((r): r is typeof r & { role: OrganizationRole } =>
      isOrganizationRole(r.role),
    )
    .map((r) => ({
      organization: r.org,
      role: r.role,
      membershipId: r.membershipId,
    }));
}

export async function createOrganizationWithOwner(params: {
  actorUserId: string;
  sessionId?: string | null;
  correlationId: string;
  input: unknown;
}) {
  const parsed = createOrganizationInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      "Please review the organization onboarding fields.",
      formatZodIssues(parsed.error),
    );
  }

  const currencyMeta = getCurrencyMetadata(parsed.data.baseCurrency);
  if (!isValidTimezone(parsed.data.timezone)) {
    throw new ValidationError("Invalid IANA timezone selected.", {
      timezone: ["Select a valid IANA timezone (for example, Asia/Dhaka or UTC)."],
    });
  }

  try {
    return await withTransaction(async (tx) => {
      const existingSlug = await tx
        .select({ id: organization.id })
        .from(organization)
        .where(eq(organization.slug, parsed.data.slug))
        .limit(1);

      if (existingSlug[0]) {
        throw new ConflictError(
          `The organization slug '${parsed.data.slug}' is already in use. Choose a distinct slug.`,
        );
      }

      const now = new Date();
      const orgId = `org_${crypto.randomUUID().replace(/-/g, "")}`;
      const memberId = `mem_${crypto.randomUUID().replace(/-/g, "")}`;

      const [createdOrg] = await tx
        .insert(organization)
        .values({
          id: orgId,
          name: parsed.data.name,
          slug: parsed.data.slug,
          logo: parsed.data.logo,
          baseCurrency: currencyMeta.code,
          baseCurrencyLockedAt: null,
          timezone: parsed.data.timezone.trim(),
          contactEmail: parsed.data.contactEmail,
          contactPhone: parsed.data.contactPhone,
          contactAddress: parsed.data.contactAddress,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.insert(member).values({
        id: memberId,
        organizationId: orgId,
        userId: params.actorUserId,
        role: "owner",
        createdAt: now,
      });

      if (params.sessionId) {
        await tx
          .update(session)
          .set({
            activeOrganizationId: orgId,
            updatedAt: now,
          })
          .where(
            and(
              eq(session.id, params.sessionId),
              eq(session.userId, params.actorUserId),
            ),
          );
      }

      await recordActivity(
        {
          organizationId: orgId,
          actorUserId: params.actorUserId,
          action: "organization.created",
          entityType: "organization",
          entityId: orgId,
          correlationId: params.correlationId,
          metadata: {
            name: createdOrg!.name,
            slug: createdOrg!.slug,
            baseCurrency: createdOrg!.baseCurrency,
            timezone: createdOrg!.timezone,
          },
        },
        tx,
      );

      return createdOrg!;
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg.includes("organization_slug_unique") || msg.includes("duplicate key")) {
      throw new ConflictError(
        `The organization slug '${parsed.data.slug}' is already taken.`,
      );
    }
    throw error;
  }
}

export async function switchActiveOrganizationForSession(params: {
  actorUserId: string;
  sessionId: string;
  targetOrganizationId: string;
  correlationId: string;
}) {
  const targetOrgId = params.targetOrganizationId.trim();
  if (!targetOrgId) {
    throw new ValidationError("Target organization ID is required.");
  }

  return withTransaction(async (tx) => {
    const rows = await tx
      .select({
        org: organization,
        role: member.role,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(
        and(
          eq(member.userId, params.actorUserId),
          eq(member.organizationId, targetOrgId),
        ),
      )
      .limit(1);

    const verified = rows[0];
    if (!verified) {
      throw new ForbiddenError(
        "Cannot switch to an organization where you are not a verified member.",
      );
    }

    await tx
      .update(session)
      .set({
        activeOrganizationId: targetOrgId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(session.id, params.sessionId),
          eq(session.userId, params.actorUserId),
        ),
      );

    await recordActivity(
      {
        organizationId: targetOrgId,
        actorUserId: params.actorUserId,
        action: "organization.switched",
        entityType: "organization",
        entityId: targetOrgId,
        correlationId: params.correlationId,
        metadata: {
          role: verified.role,
        },
      },
      tx,
    );

    return verified.org;
  });
}

export async function updateOrganizationSettings(params: {
  ctx: TenantContext;
  input: unknown;
}) {
  assertRolePermission(params.ctx.membership.role, {
    organization: ["update"],
    settings: ["update"],
  });

  const parsed = updateOrganizationSettingsSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      "Please review the organization profile settings.",
      formatZodIssues(parsed.error),
    );
  }

  const currencyMeta = getCurrencyMetadata(parsed.data.baseCurrency);
  if (!isValidTimezone(parsed.data.timezone)) {
    throw new ValidationError("Invalid IANA timezone selected.", {
      timezone: ["Select a valid IANA timezone."],
    });
  }

  return withTransaction(async (tx) => {
    const [currentOrg] = await tx
      .select()
      .from(organization)
      .where(eq(organization.id, params.ctx.organization.id))
      .limit(1);

    if (!currentOrg) {
      throw new ForbiddenError("Active organization could not be located.");
    }

    assertBaseCurrencyChangeAllowed(currentOrg, currencyMeta.code);

    const currencyChanged = currentOrg.baseCurrency !== currencyMeta.code;
    const timezoneChanged =
      currentOrg.timezone !== parsed.data.timezone.trim();

    const now = new Date();
    const [updated] = await tx
      .update(organization)
      .set({
        name: parsed.data.name,
        logo: parsed.data.logo,
        baseCurrency: currencyMeta.code,
        timezone: parsed.data.timezone.trim(),
        contactEmail: parsed.data.contactEmail,
        contactPhone: parsed.data.contactPhone,
        contactAddress: parsed.data.contactAddress,
        updatedAt: now,
      })
      .where(eq(organization.id, currentOrg.id))
      .returning();

    if (currencyChanged) {
      await recordActivity(
        {
          organizationId: currentOrg.id,
          actorUserId: params.ctx.user.id,
          action: "organization.base_currency_changed",
          entityType: "settings",
          entityId: currentOrg.id,
          correlationId: params.ctx.correlationId,
          metadata: {
            previousBaseCurrency: currentOrg.baseCurrency,
            newBaseCurrency: currencyMeta.code,
            baseCurrencyLocked: false,
          },
        },
        tx,
      );
    }

    await recordActivity(
      {
        organizationId: currentOrg.id,
        actorUserId: params.ctx.user.id,
        action:
          currencyChanged || timezoneChanged
            ? "settings.updated"
            : "organization.updated",
        entityType: "organization",
        entityId: currentOrg.id,
        correlationId: params.ctx.correlationId,
        metadata: {
          name: updated!.name,
          baseCurrency: updated!.baseCurrency,
          timezone: updated!.timezone,
          contactEmailUpdated: currentOrg.contactEmail !== updated!.contactEmail,
        },
      },
      tx,
    );

    return updated!;
  });
}

export async function getFoundationDashboardSummary(
  ctx: TenantContext,
  executor: DbExecutor = getDb(),
) {
  const now = new Date();

  const [memberCountRow] = await executor
    .select({ value: count() })
    .from(member)
    .where(eq(member.organizationId, ctx.organization.id));

  const [pendingInvitesRow] = await executor
    .select({ value: count() })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, ctx.organization.id),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, now),
      ),
    );

  const [fxCountRow] = await executor
    .select({ value: count() })
    .from(exchangeRates)
    .where(eq(exchangeRates.organizationId, ctx.organization.id));

  const canReadAudit = hasRolePermission(ctx.membership.role, {
    activity_logs: ["read"],
  });

  const recentAudit = canReadAudit
    ? (
        await listActivityLogsForTenant({
          organizationId: ctx.organization.id,
          actorRole: ctx.membership.role,
          rawFilters: { page: 1, pageSize: 6 },
          executor,
        })
      ).items
    : [];

  return {
    organization: ctx.organization,
    actorRole: ctx.membership.role,
    memberCount: Number(memberCountRow?.value ?? 0),
    pendingInvitationCount: Number(pendingInvitesRow?.value ?? 0),
    exchangeRateCount: Number(fxCountRow?.value ?? 0),
    baseCurrencyLocked: isBaseCurrencyLocked(ctx.organization),
    emailConfigured: isEmailDeliveryConfigured(),
    canReadAudit,
    recentAudit,
  };
}
