import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listOrganizationStaffDirectory } from "@/modules/rbac/staff-service";
import { StaffManagementClient } from "./staff-management-client";

export const metadata: Metadata = {
  title: "Staff Management",
};

export default async function StaffManagementPage() {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { members: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const directory = await listOrganizationStaffDirectory(ctx);
  const activePending = directory.invitations.filter(
    (inv) => inv.effectiveStatus === "pending",
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Staff management</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Manage organization memberships, enforce five-role RBAC permissions,
          and protect organization ownership.
        </p>
      </div>

      <StaffManagementClient
        organizationId={ctx.organization.id}
        currentUserId={ctx.user.id}
        actorRole={ctx.membership.role}
        canInvite={hasRolePermission(ctx.membership.role, {
          members: ["invite"],
        })}
        canUpdateRole={hasRolePermission(ctx.membership.role, {
          members: ["update_role"],
        })}
        canRemove={hasRolePermission(ctx.membership.role, {
          members: ["remove"],
        })}
        canCancelInvite={hasRolePermission(ctx.membership.role, {
          members: ["cancel_invitation"],
        })}
        members={directory.members.map((m) => ({
          ...m,
          joinedAt: m.joinedAt.toISOString(),
        }))}
        pendingInvites={activePending.map((inv) => ({
          id: inv.id,
          email: inv.email,
          role: inv.role,
          effectiveStatus: inv.effectiveStatus,
          expiresAt: inv.expiresAt.toISOString(),
          inviterName: inv.inviterName,
        }))}
      />
    </div>
  );
}
