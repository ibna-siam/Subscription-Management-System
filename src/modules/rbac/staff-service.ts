import crypto from "node:crypto";
import { and, count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor, getDb, withTransaction } from "@/db/client";
import {
  invitation,
  member,
  ORGANIZATION_ROLES,
  organization,
  type OrganizationRole,
  session,
  user,
} from "@/db/schema";
import { escapeHtml, sendTransactionalEmail } from "@/lib/email";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { recordActivity } from "@/modules/activity-logs/service";
import type {
  AuthenticatedSessionContext,
  TenantContext,
} from "@/modules/organizations/context";
import {
  assertCanAssignRole,
  assertCanManageMember,
  assertRolePermission,
  isOrganizationRole,
} from "./permissions";

const inviteInputSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Provide a valid email address for the staff invitation.")
    .transform((e) => e.toLowerCase()),
  role: z.enum(ORGANIZATION_ROLES),
});

export interface StaffMemberDirectoryItem {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: OrganizationRole;
  joinedAt: Date;
}

export interface OrganizationInvitationItem {
  id: string;
  email: string;
  role: OrganizationRole;
  status: string;
  effectiveStatus: "pending" | "expired" | "accepted" | "rejected" | "canceled";
  expiresAt: Date;
  createdAt: Date;
  inviterId: string;
  inviterName: string | null;
}

export async function listOrganizationStaffDirectory(
  ctx: TenantContext,
  executor: DbExecutor = getDb(),
): Promise<{
  members: StaffMemberDirectoryItem[];
  invitations: OrganizationInvitationItem[];
}> {
  assertRolePermission(ctx.membership.role, { members: ["read"] });

  const memberRows = await executor
    .select({
      memberId: member.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      role: member.role,
      joinedAt: member.createdAt,
    })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(eq(member.organizationId, ctx.organization.id))
    .orderBy(member.createdAt);

  const inviteRows = await executor
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
      inviterId: invitation.inviterId,
      inviterName: user.name,
    })
    .from(invitation)
    .leftJoin(user, eq(invitation.inviterId, user.id))
    .where(eq(invitation.organizationId, ctx.organization.id))
    .orderBy(desc(invitation.createdAt));

  const nowMs = Date.now();

  return {
    members: memberRows
      .filter((m): m is typeof m & { role: OrganizationRole } =>
        isOrganizationRole(m.role),
      )
      .map((m) => ({
        memberId: m.memberId,
        userId: m.userId,
        name: m.name,
        email: m.email,
        emailVerified: m.emailVerified,
        role: m.role,
        joinedAt: m.joinedAt,
      })),
    invitations: inviteRows
      .filter((inv): inv is typeof inv & { role: OrganizationRole } =>
        isOrganizationRole(inv.role),
      )
      .map((inv) => {
        const isExpired =
          inv.status === "pending" && inv.expiresAt.getTime() <= nowMs;
        const effectiveStatus = isExpired
          ? "expired"
          : (inv.status as OrganizationInvitationItem["effectiveStatus"]);
        return {
          ...inv,
          effectiveStatus,
        };
      }),
  };
}

export async function inviteStaffToOrganization(params: {
  ctx: TenantContext;
  input: unknown;
  applicationUrl?: string;
  emailEnvOverrides?: {
    RESEND_API_KEY?: string;
    EMAIL_FROM?: string;
  };
}) {
  assertRolePermission(params.ctx.membership.role, { members: ["invite"] });

  const parsed = inviteInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError("Invalid invitation details.", {
      email: parsed.error.issues.map((i) => i.message),
    });
  }

  assertCanAssignRole(params.ctx.membership.role, parsed.data.role);

  const createdInvite = await withTransaction(async (tx) => {
    const existingMember = await tx
      .select({ memberId: member.id })
      .from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(
        and(
          eq(member.organizationId, params.ctx.organization.id),
          eq(user.email, parsed.data.email),
        ),
      )
      .limit(1);

    if (existingMember[0]) {
      throw new ConflictError(
        `${parsed.data.email} is already an active member of this organization.`,
      );
    }

    const existingPending = await tx
      .select({
        id: invitation.id,
        expiresAt: invitation.expiresAt,
      })
      .from(invitation)
      .where(
        and(
          eq(invitation.organizationId, params.ctx.organization.id),
          eq(invitation.email, parsed.data.email),
          eq(invitation.status, "pending"),
        ),
      )
      .limit(1);

    if (
      existingPending[0] &&
      existingPending[0].expiresAt.getTime() > Date.now()
    ) {
      throw new ConflictError(
        `An active pending invitation already exists for ${parsed.data.email}. Cancel it first before re-inviting.`,
      );
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const inviteId = `inv_${crypto.randomUUID().replace(/-/g, "")}`;

    const [inserted] = await tx
      .insert(invitation)
      .values({
        id: inviteId,
        organizationId: params.ctx.organization.id,
        email: parsed.data.email,
        role: parsed.data.role,
        status: "pending",
        expiresAt,
        inviterId: params.ctx.user.id,
        createdAt: now,
      })
      .returning();

    await recordActivity(
      {
        organizationId: params.ctx.organization.id,
        actorUserId: params.ctx.user.id,
        action: "staff.invited",
        entityType: "invitation",
        entityId: inviteId,
        correlationId: params.ctx.correlationId,
        metadata: {
          inviteeEmail: parsed.data.email,
          assignedRole: parsed.data.role,
          expiresAt: expiresAt.toISOString(),
        },
      },
      tx,
    );

    return inserted!;
  });

  const baseAppUrl = (
    params.applicationUrl ??
    process.env.APPLICATION_URL ??
    process.env.BETTER_AUTH_URL ??
    "http://localhost:3000"
  ).replace(/\/$/, "");
  const acceptUrl = `${baseAppUrl}/accept-invitation/${encodeURIComponent(createdInvite.id)}`;

  const emailOutcome = await sendTransactionalEmail(
    {
      to: createdInvite.email,
      subject: `Invitation to join ${params.ctx.organization.name}`,
      category: "staff_invitation",
      correlationId: params.ctx.correlationId,
      text: `${params.ctx.user.name} invited you to join ${params.ctx.organization.name} with the ${createdInvite.role} role. Accept your invitation before ${createdInvite.expiresAt.toUTCString()}: ${acceptUrl}`,
      html: `<p><strong>${escapeHtml(params.ctx.user.name)}</strong> invited you to join <strong>${escapeHtml(params.ctx.organization.name)}</strong> as <strong>${escapeHtml(createdInvite.role)}</strong>.</p><p><a href="${escapeHtml(acceptUrl)}">Accept organization invitation</a></p><p>This invitation expires on ${escapeHtml(createdInvite.expiresAt.toUTCString())}.</p>`,
    },
    params.emailEnvOverrides,
  );

  return {
    invitation: createdInvite,
    emailOutcome,
  };
}

export async function cancelStaffInvitation(params: {
  ctx: TenantContext;
  invitationId: string;
}) {
  assertRolePermission(params.ctx.membership.role, {
    members: ["cancel_invitation"],
  });

  const trimmedId = params.invitationId.trim();
  if (!trimmedId) {
    throw new ValidationError("Invitation ID is required.");
  }

  return withTransaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(invitation)
      .where(
        and(
          eq(invitation.id, trimmedId),
          eq(invitation.organizationId, params.ctx.organization.id),
        ),
      )
      .limit(1);

    if (!target) {
      throw new NotFoundError("Invitation not found in this organization.");
    }

    if (target.status !== "pending") {
      throw new ConflictError(
        `Only pending invitations can be canceled (current status: ${target.status}).`,
      );
    }

    if (isOrganizationRole(target.role)) {
      assertCanAssignRole(params.ctx.membership.role, target.role);
    }

    const [updated] = await tx
      .update(invitation)
      .set({ status: "canceled" })
      .where(
        and(
          eq(invitation.id, target.id),
          eq(invitation.organizationId, params.ctx.organization.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.ctx.organization.id,
        actorUserId: params.ctx.user.id,
        action: "staff.invitation_canceled",
        entityType: "invitation",
        entityId: target.id,
        correlationId: params.ctx.correlationId,
        metadata: {
          inviteeEmail: target.email,
          role: target.role,
        },
      },
      tx,
    );

    return updated!;
  });
}

export async function getInvitationForAcceptance(
  invitationId: string,
  executor: DbExecutor = getDb(),
) {
  const rows = await executor
    .select({
      invite: invitation,
      orgName: organization.name,
      orgSlug: organization.slug,
      inviterName: user.name,
    })
    .from(invitation)
    .innerJoin(organization, eq(invitation.organizationId, organization.id))
    .leftJoin(user, eq(invitation.inviterId, user.id))
    .where(eq(invitation.id, invitationId.trim()))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  const isExpired =
    row.invite.status === "pending" &&
    row.invite.expiresAt.getTime() <= Date.now();

  return {
    ...row,
    isExpired,
  };
}

export async function acceptOrganizationInvitation(params: {
  sessionCtx: AuthenticatedSessionContext;
  invitationId: string;
}) {
  const trimmedId = params.invitationId.trim();
  if (!trimmedId) {
    throw new ValidationError("Invitation ID is required.");
  }

  return withTransaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(invitation)
      .where(eq(invitation.id, trimmedId))
      .limit(1);

    if (!target) {
      throw new NotFoundError("This invitation could not be found.");
    }

    if (
      target.email.toLowerCase() !== params.sessionCtx.user.email.toLowerCase()
    ) {
      throw new ForbiddenError(
        "This invitation was issued to a different email address.",
      );
    }

    if (target.status !== "pending") {
      throw new ConflictError(
        `This invitation is no longer active (status: ${target.status}).`,
      );
    }

    if (target.expiresAt.getTime() <= Date.now()) {
      throw new ConflictError(
        "This invitation has expired. Ask an organization administrator to send a new invitation.",
      );
    }

    if (!isOrganizationRole(target.role)) {
      throw new ValidationError("Invitation carries an invalid role.");
    }

    const existingMembership = await tx
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.organizationId, target.organizationId),
          eq(member.userId, params.sessionCtx.user.id),
        ),
      )
      .limit(1);

    const now = new Date();
    const memberId =
      existingMembership[0]?.id ??
      `mem_${crypto.randomUUID().replace(/-/g, "")}`;

    if (!existingMembership[0]) {
      await tx.insert(member).values({
        id: memberId,
        organizationId: target.organizationId,
        userId: params.sessionCtx.user.id,
        role: target.role,
        createdAt: now,
      });
    }

    await tx
      .update(invitation)
      .set({ status: "accepted" })
      .where(eq(invitation.id, target.id));

    await tx
      .update(session)
      .set({
        activeOrganizationId: target.organizationId,
        updatedAt: now,
      })
      .where(
        and(
          eq(session.id, params.sessionCtx.session.id),
          eq(session.userId, params.sessionCtx.user.id),
        ),
      );

    await recordActivity(
      {
        organizationId: target.organizationId,
        actorUserId: params.sessionCtx.user.id,
        action: "staff.invitation_accepted",
        entityType: "member",
        entityId: memberId,
        correlationId: params.sessionCtx.correlationId,
        metadata: {
          invitationId: target.id,
          assignedRole: target.role,
        },
      },
      tx,
    );

    return {
      organizationId: target.organizationId,
      role: target.role,
      memberId,
    };
  });
}

export async function changeOrganizationMemberRole(params: {
  ctx: TenantContext;
  memberId: string;
  newRole: string;
}) {
  assertRolePermission(params.ctx.membership.role, {
    members: ["update_role"],
  });

  if (!isOrganizationRole(params.newRole)) {
    throw new ValidationError(`Unsupported role '${params.newRole}'.`);
  }
  const nextRole: OrganizationRole = params.newRole;

  return withTransaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(member)
      .where(
        and(
          eq(member.id, params.memberId.trim()),
          eq(member.organizationId, params.ctx.organization.id),
        ),
      )
      .limit(1);

    if (!target) {
      throw new NotFoundError("Member not found in this organization.");
    }

    if (!isOrganizationRole(target.role)) {
      throw new ValidationError("Target member carries an invalid role.");
    }

    // Prevent self-escalation or self-modification by non-owners
    if (
      target.userId === params.ctx.user.id &&
      params.ctx.membership.role !== "owner"
    ) {
      throw new ForbiddenError("You cannot modify your own organization role.");
    }

    assertCanManageMember(params.ctx.membership.role, target.role);
    assertCanAssignRole(params.ctx.membership.role, nextRole);

    if (target.role === nextRole) {
      return target;
    }

    // Last-owner protection
    if (target.role === "owner" && nextRole !== "owner") {
      const [ownerCountRow] = await tx
        .select({ value: count() })
        .from(member)
        .where(
          and(
            eq(member.organizationId, params.ctx.organization.id),
            eq(member.role, "owner"),
          ),
        );

      if (Number(ownerCountRow?.value ?? 0) <= 1) {
        throw new ConflictError(
          "Organization ownership protection: cannot demote the last remaining owner.",
        );
      }
    }

    const [updated] = await tx
      .update(member)
      .set({ role: nextRole })
      .where(
        and(
          eq(member.id, target.id),
          eq(member.organizationId, params.ctx.organization.id),
        ),
      )
      .returning();

    await recordActivity(
      {
        organizationId: params.ctx.organization.id,
        actorUserId: params.ctx.user.id,
        action: "staff.role_changed",
        entityType: "member",
        entityId: target.id,
        correlationId: params.ctx.correlationId,
        metadata: {
          targetUserId: target.userId,
          previousRole: target.role,
          newRole: nextRole,
        },
      },
      tx,
    );

    return updated!;
  });
}

export async function removeOrganizationMember(params: {
  ctx: TenantContext;
  memberId: string;
}) {
  assertRolePermission(params.ctx.membership.role, { members: ["remove"] });

  return withTransaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(member)
      .where(
        and(
          eq(member.id, params.memberId.trim()),
          eq(member.organizationId, params.ctx.organization.id),
        ),
      )
      .limit(1);

    if (!target) {
      throw new NotFoundError("Member not found in this organization.");
    }

    if (!isOrganizationRole(target.role)) {
      throw new ValidationError("Target member carries an invalid role.");
    }

    assertCanManageMember(params.ctx.membership.role, target.role);

    if (target.role === "owner") {
      const [ownerCountRow] = await tx
        .select({ value: count() })
        .from(member)
        .where(
          and(
            eq(member.organizationId, params.ctx.organization.id),
            eq(member.role, "owner"),
          ),
        );

      if (Number(ownerCountRow?.value ?? 0) <= 1) {
        throw new ConflictError(
          "Organization ownership protection: cannot remove the last remaining owner.",
        );
      }
    }

    await tx
      .delete(member)
      .where(
        and(
          eq(member.id, target.id),
          eq(member.organizationId, params.ctx.organization.id),
        ),
      );

    await tx
      .update(session)
      .set({
        activeOrganizationId: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(session.userId, target.userId),
          eq(session.activeOrganizationId, params.ctx.organization.id),
        ),
      );

    await recordActivity(
      {
        organizationId: params.ctx.organization.id,
        actorUserId: params.ctx.user.id,
        action: "staff.member_removed",
        entityType: "member",
        entityId: target.id,
        correlationId: params.ctx.correlationId,
        metadata: {
          removedUserId: target.userId,
          removedRole: target.role,
        },
      },
      tx,
    );

    return { removedMemberId: target.id };
  });
}
