"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { OrganizationRole } from "@/db/schema";
import {
  type ActionResult,
  actionFailure,
  actionSuccess,
} from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { assertRateLimit } from "@/lib/rate-limit";
import {
  requireAuthenticatedSession,
  requireTenantContext,
} from "@/modules/organizations/context";
import {
  acceptOrganizationInvitation,
  cancelStaffInvitation,
  changeOrganizationMemberRole,
  inviteStaffToOrganization,
  removeOrganizationMember,
} from "./staff-service";

export async function inviteStaffMemberAction(input: {
  expectedOrganizationId?: string;
  email: string;
  role: OrganizationRole;
}): Promise<
  ActionResult<{
    invitationId: string;
    emailDelivered: boolean;
  }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { members: ["invite"] },
    });

    assertRateLimit({
      key: `staff:invite:${ctx.organization.id}:${ctx.user.id}`,
      limit: 20,
      windowMs: 60_000,
    });

    const result = await inviteStaffToOrganization({
      ctx,
      input: {
        email: input.email,
        role: input.role,
      },
    });

    revalidatePath("/staff");
    revalidatePath("/invitations");
    revalidatePath("/dashboard");
    revalidatePath("/activity-logs");

    const warning = result.emailOutcome.delivered
      ? undefined
      : `${result.emailOutcome.warningMessage} The invitation record is active; share the invitation acceptance page URL only over an authorized internal channel after configuring email.`;

    return actionSuccess(
      {
        invitationId: result.invitation.id,
        emailDelivered: result.emailOutcome.delivered,
      },
      correlationId,
      warning,
    );
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "rbac",
      operation: "inviteStaffMemberAction",
    });
  }
}

export async function cancelStaffInvitationAction(input: {
  expectedOrganizationId?: string;
  invitationId: string;
}): Promise<ActionResult<{ invitationId: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { members: ["cancel_invitation"] },
    });

    const canceled = await cancelStaffInvitation({
      ctx,
      invitationId: input.invitationId,
    });

    revalidatePath("/staff");
    revalidatePath("/invitations");
    revalidatePath("/dashboard");
    revalidatePath("/activity-logs");

    return actionSuccess({ invitationId: canceled.id }, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "rbac",
      operation: "cancelStaffInvitationAction",
    });
  }
}

export async function acceptInvitationAction(
  invitationId: string,
): Promise<ActionResult<{ organizationId: string; role: OrganizationRole }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const sessionCtx = await requireAuthenticatedSession({
      headers: reqHeaders,
    });

    const accepted = await acceptOrganizationInvitation({
      sessionCtx,
      invitationId,
    });

    revalidatePath("/", "layout");
    return actionSuccess(
      {
        organizationId: accepted.organizationId,
        role: accepted.role,
      },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "rbac",
      operation: "acceptInvitationAction",
    });
  }
}

export async function changeMemberRoleAction(input: {
  expectedOrganizationId?: string;
  memberId: string;
  newRole: OrganizationRole;
}): Promise<ActionResult<{ memberId: string; role: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { members: ["update_role"] },
    });

    const updated = await changeOrganizationMemberRole({
      ctx,
      memberId: input.memberId,
      newRole: input.newRole,
    });

    revalidatePath("/staff");
    revalidatePath("/activity-logs");

    return actionSuccess(
      { memberId: updated.id, role: updated.role },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "rbac",
      operation: "changeMemberRoleAction",
    });
  }
}

export async function removeMemberAction(input: {
  expectedOrganizationId?: string;
  memberId: string;
}): Promise<ActionResult<{ removedMemberId: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { members: ["remove"] },
    });

    const result = await removeOrganizationMember({
      ctx,
      memberId: input.memberId,
    });

    revalidatePath("/staff");
    revalidatePath("/dashboard");
    revalidatePath("/activity-logs");

    return actionSuccess(result, correlationId);
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "rbac",
      operation: "removeMemberAction",
    });
  }
}
