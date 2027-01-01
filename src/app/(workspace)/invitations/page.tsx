import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { listOrganizationStaffDirectory } from "@/modules/rbac/staff-service";
import { InvitationsClient } from "./invitations-client";

export const metadata: Metadata = {
  title: "Invitation Management",
};

export default async function InvitationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const ctx = await requireTenantContext();
  if (!hasRolePermission(ctx.membership.role, { members: ["read"] })) {
    redirect("/access-denied?reason=role");
  }

  const params = await searchParams;
  const statusFilter = params.status?.trim().toLowerCase() || "all";

  const directory = await listOrganizationStaffDirectory(ctx);
  const filtered =
    statusFilter === "all"
      ? directory.invitations
      : directory.invitations.filter(
          (inv) => inv.effectiveStatus === statusFilter,
        );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Invitation management</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Track pending, expired, accepted, and canceled staff invitations for{" "}
          {ctx.organization.name}.
        </p>
      </div>

      <InvitationsClient
        organizationId={ctx.organization.id}
        actorRole={ctx.membership.role}
        canInvite={hasRolePermission(ctx.membership.role, {
          members: ["invite"],
        })}
        canCancel={hasRolePermission(ctx.membership.role, {
          members: ["cancel_invitation"],
        })}
        activeStatusFilter={statusFilter}
        invitations={filtered.map((inv) => ({
          id: inv.id,
          email: inv.email,
          role: inv.role,
          effectiveStatus: inv.effectiveStatus,
          expiresAt: inv.expiresAt.toISOString(),
          createdAt: inv.createdAt.toISOString(),
          inviterName: inv.inviterName,
        }))}
      />
    </div>
  );
}
