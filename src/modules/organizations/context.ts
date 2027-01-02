import { and, eq } from "drizzle-orm";
import { headers as nextHeaders } from "next/headers";
import { cache } from "react";
import { type DbExecutor, getDb } from "@/db/client";
import {
  member,
  organization,
  type OrganizationRole,
} from "@/db/schema";
import { resolveCorrelationId } from "@/lib/correlation";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { getAuth, type AuthInstance } from "@/modules/auth/server";
import {
  assertRolePermission,
  isOrganizationRole,
  type PermissionMap,
} from "@/modules/rbac/permissions";

export interface AuthenticatedSessionContext {
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    image: string | null;
  };
  session: {
    id: string;
    activeOrganizationId: string | null;
    expiresAt: Date;
  };
  correlationId: string;
}

export interface TenantContext extends AuthenticatedSessionContext {
  session: {
    id: string;
    activeOrganizationId: string;
    expiresAt: Date;
  };
  organization: typeof organization.$inferSelect;
  membership: {
    id: string;
    role: OrganizationRole;
    createdAt: Date;
  };
}

async function fetchOptionalSessionContext(options?: {
  headers?: Headers;
  auth?: AuthInstance;
}): Promise<AuthenticatedSessionContext | null> {
  const reqHeaders = options?.headers ?? (await nextHeaders());
  const correlationId = resolveCorrelationId(reqHeaders);
  const auth = options?.auth ?? getAuth();

  const resolved = await auth.api.getSession({
    headers: reqHeaders,
  });

  if (!resolved?.session || !resolved?.user) {
    return null;
  }

  const rawSession = resolved.session as {
    id: string;
    activeOrganizationId?: string | null;
    expiresAt: Date | string;
  };

  return {
    user: {
      id: resolved.user.id,
      name: resolved.user.name,
      email: resolved.user.email,
      emailVerified: Boolean(resolved.user.emailVerified),
      image: resolved.user.image ?? null,
    },
    session: {
      id: rawSession.id,
      activeOrganizationId: rawSession.activeOrganizationId ?? null,
      expiresAt:
        rawSession.expiresAt instanceof Date
          ? rawSession.expiresAt
          : new Date(rawSession.expiresAt),
    },
    correlationId,
  };
}

/**
 * Request-scoped React `cache()` deduplication ensures layout and page
 * share a single Better Auth session lookup per HTTP request without any
 * cross-request or cross-tenant caching risk.
 */
const getCachedDefaultSessionContext = cache(async () =>
  fetchOptionalSessionContext(),
);

export async function getOptionalSessionContext(options?: {
  headers?: Headers;
  auth?: AuthInstance;
}): Promise<AuthenticatedSessionContext | null> {
  if (options?.headers || options?.auth) {
    return fetchOptionalSessionContext(options);
  }
  return getCachedDefaultSessionContext();
}

export async function requireAuthenticatedSession(options?: {
  headers?: Headers;
  auth?: AuthInstance;
}): Promise<AuthenticatedSessionContext> {
  const ctx = await getOptionalSessionContext(options);
  if (!ctx) {
    throw new UnauthorizedError("Please sign in to continue.");
  }
  return ctx;
}

const fetchCachedMembership = cache(
  async (userId: string, activeOrgId: string) => {
    const executor = getDb();
    const rows = await executor
      .select({
        org: organization,
        membershipId: member.id,
        membershipRole: member.role,
        membershipCreatedAt: member.createdAt,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(
        and(
          eq(member.userId, userId),
          eq(member.organizationId, activeOrgId),
        ),
      )
      .limit(1);

    return rows[0] ?? null;
  },
);

/**
 * Resolves and verifies active tenant membership directly against PostgreSQL.
 * Never trusts client-supplied `organizationId` as authorization evidence.
 * Deduplicated per HTTP request via React `cache()` when using the default DB.
 */
export async function resolveTenantContextFromSession(
  sessionCtx: AuthenticatedSessionContext,
  options?: {
    expectedOrganizationId?: string;
    permissions?: PermissionMap;
    executor?: DbExecutor;
  },
): Promise<TenantContext> {
  const activeOrgId = sessionCtx.session.activeOrganizationId;

  if (!activeOrgId) {
    throw new ForbiddenError(
      "No active organization is selected for this session.",
    );
  }

  if (
    options?.expectedOrganizationId &&
    options.expectedOrganizationId.trim() !== activeOrgId
  ) {
    throw new ForbiddenError(
      "Organization context mismatch: client-supplied organization ID does not match verified active session.",
    );
  }

  let match;
  if (options?.executor) {
    const rows = await options.executor
      .select({
        org: organization,
        membershipId: member.id,
        membershipRole: member.role,
        membershipCreatedAt: member.createdAt,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(
        and(
          eq(member.userId, sessionCtx.user.id),
          eq(member.organizationId, activeOrgId),
        ),
      )
      .limit(1);
    match = rows[0] ?? null;
  } else {
    match = await fetchCachedMembership(sessionCtx.user.id, activeOrgId);
  }
  if (!match) {
    throw new ForbiddenError(
      "Access denied: you do not hold an active membership in this organization.",
    );
  }

  if (!isOrganizationRole(match.membershipRole)) {
    throw new ForbiddenError(
      `Unrecognized membership role '${match.membershipRole}' on organization record.`,
    );
  }

  if (options?.permissions) {
    assertRolePermission(match.membershipRole, options.permissions);
  }

  return {
    ...sessionCtx,
    session: {
      ...sessionCtx.session,
      activeOrganizationId: activeOrgId,
    },
    organization: match.org,
    membership: {
      id: match.membershipId,
      role: match.membershipRole,
      createdAt: match.membershipCreatedAt,
    },
  };
}

export async function requireTenantContext(options?: {
  headers?: Headers;
  auth?: AuthInstance;
  expectedOrganizationId?: string;
  permissions?: PermissionMap;
  executor?: DbExecutor;
}): Promise<TenantContext> {
  const sessionCtx = await requireAuthenticatedSession({
    headers: options?.headers,
    auth: options?.auth,
  });
  return resolveTenantContextFromSession(sessionCtx, {
    expectedOrganizationId: options?.expectedOrganizationId,
    permissions: options?.permissions,
    executor: options?.executor,
  });
}
