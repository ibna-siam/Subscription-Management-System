"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RoleBadge } from "@/components/ui/role-badge";
import { ORGANIZATION_ROLES, type OrganizationRole } from "@/db/schema";
import {
  cancelStaffInvitationAction,
  changeMemberRoleAction,
  inviteStaffMemberAction,
  removeMemberAction,
} from "@/modules/rbac/actions";
import {
  canActorAssignRole,
  canActorManageMember,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from "@/modules/rbac/permissions";

export interface ClientStaffMember {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: OrganizationRole;
  joinedAt: string;
}

export interface ClientPendingInvite {
  id: string;
  email: string;
  role: OrganizationRole;
  effectiveStatus: "pending" | "expired" | "accepted" | "rejected" | "canceled";
  expiresAt: string;
  inviterName: string | null;
}

export function StaffManagementClient({
  organizationId,
  currentUserId,
  actorRole,
  canInvite,
  canUpdateRole,
  canRemove,
  canCancelInvite,
  members,
  pendingInvites,
}: {
  organizationId: string;
  currentUserId: string;
  actorRole: OrganizationRole;
  canInvite: boolean;
  canUpdateRole: boolean;
  canRemove: boolean;
  canCancelInvite: boolean;
  members: ClientStaffMember[];
  pendingInvites: ClientPendingInvite[];
}) {
  const router = useRouter();
  const inviteEmailId = useId();
  const inviteRoleId = useId();

  const assignableRoles = ORGANIZATION_ROLES.filter((role) =>
    canActorAssignRole(actorRole, role),
  );

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<OrganizationRole>(
    assignableRoles.includes("staff")
      ? "staff"
      : (assignableRoles[0] ?? "viewer"),
  );
  const [selectedRoles, setSelectedRoles] = useState<
    Record<string, OrganizationRole>
  >({});
  const [memberToRemove, setMemberToRemove] =
    useState<ClientStaffMember | null>(null);
  const [inviteToCancel, setInviteToCancel] =
    useState<ClientPendingInvite | null>(null);

  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning" | "error";
    title: string;
    detail?: string;
    correlationId?: string;
  } | null>(null);

  const [isPending, startTransition] = useTransition();

  const ownerCount = members.filter((m) => m.role === "owner").length;

  function handleInviteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await inviteStaffMemberAction({
        expectedOrganizationId: organizationId,
        email: inviteEmail,
        role: inviteRole,
      });

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Could not send invitation",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        return;
      }

      setInviteEmail("");
      setFeedback({
        tone: result.warning ? "warning" : "success",
        title: result.data.emailDelivered
          ? "Invitation dispatched"
          : "Invitation created (email provider not configured)",
        detail: result.warning,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  function handleRoleChangeSave(member: ClientStaffMember) {
    const nextRole = selectedRoles[member.memberId] ?? member.role;
    if (nextRole === member.role) return;
    setFeedback(null);

    startTransition(async () => {
      const result = await changeMemberRoleAction({
        expectedOrganizationId: organizationId,
        memberId: member.memberId,
        newRole: nextRole,
      });

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Role change rejected",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        return;
      }

      setFeedback({
        tone: "success",
        title: `Updated role for ${member.name} to ${ROLE_LABELS[nextRole]}`,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  function confirmMemberRemoval() {
    if (!memberToRemove) return;
    const target = memberToRemove;
    setFeedback(null);

    startTransition(async () => {
      const result = await removeMemberAction({
        expectedOrganizationId: organizationId,
        memberId: target.memberId,
      });

      setMemberToRemove(null);

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Member removal rejected",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        return;
      }

      setFeedback({
        tone: "success",
        title: `Removed ${target.name} from this organization`,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  function confirmCancelInvitation() {
    if (!inviteToCancel) return;
    const target = inviteToCancel;
    setFeedback(null);

    startTransition(async () => {
      const result = await cancelStaffInvitationAction({
        expectedOrganizationId: organizationId,
        invitationId: target.id,
      });

      setInviteToCancel(null);

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Could not cancel invitation",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        return;
      }

      setFeedback({
        tone: "success",
        title: `Canceled invitation for ${target.email}`,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  return (
    <div className="space-y-8">
      {feedback ? (
        <AlertBanner
          tone={feedback.tone}
          title={feedback.title}
          correlationId={feedback.correlationId}
        >
          {feedback.detail}
        </AlertBanner>
      ) : null}

      {canInvite && assignableRoles.length > 0 ? (
        <section
          aria-labelledby="invite-staff-heading"
          className="rounded-lg p-5 sm:p-6"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <h2 id="invite-staff-heading" className="m-0 text-base font-semibold">
            Invite staff member
          </h2>
          <p
            className="m-0 mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            Invitations expire automatically after 7 days and require the
            recipient to sign in with the exact invited email address.
          </p>

          <form
            onSubmit={handleInviteSubmit}
            className="mt-4 grid gap-4 sm:grid-cols-12 sm:items-end"
          >
            <div className="flex flex-col gap-1 sm:col-span-6">
              <label htmlFor={inviteEmailId} className="text-sm font-medium">
                Staff email address<span aria-hidden="true"> *</span>
              </label>
              <input
                id={inviteEmailId}
                name="email"
                type="email"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                disabled={isPending}
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="field-input"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-3">
              <label htmlFor={inviteRoleId} className="text-sm font-medium">
                Assigned role<span aria-hidden="true"> *</span>
              </label>
              <select
                id={inviteRoleId}
                name="role"
                disabled={isPending}
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as OrganizationRole)
                }
                className="field-input"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={isPending}
                className="btn-primary w-full"
              >
                {isPending ? "Sending..." : "Send invitation"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {/* Active Members Table */}
      <section aria-labelledby="members-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="members-heading" className="m-0 text-base font-semibold">
            Active organization members ({members.length})
          </h2>
          <Link
            href="/invitations"
            className="text-xs font-semibold underline-offset-2 hover:underline"
            style={{ color: "var(--accent)" }}
          >
            Manage all invitations ({pendingInvites.length} pending)
          </Link>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="members-table-caption"
          className="table-scroll-region"
        >
          <table className="data-table">
            <caption id="members-table-caption" className="visually-hidden">
              Active staff members and assigned RBAC roles
            </caption>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Account status</th>
                <th scope="col">Current role</th>
                <th scope="col">Joined (UTC)</th>
                {canUpdateRole || canRemove ? (
                  <th scope="col">Actions</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const isSelf = m.userId === currentUserId;
                const isSoleOwner = m.role === "owner" && ownerCount <= 1;
                const canModifyTarget =
                  canActorManageMember(actorRole, m.role) &&
                  !(isSelf && actorRole !== "owner") &&
                  !isSoleOwner;
                const draftRole = selectedRoles[m.memberId] ?? m.role;

                return (
                  <tr key={m.memberId}>
                    <th scope="row" className="font-normal">
                      <span className="block font-semibold">
                        {m.name}
                        {isSelf ? " (you)" : ""}
                      </span>
                      <span
                        className="block text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {m.email}
                      </span>
                    </th>

                    <td>
                      <span
                        className="inline-flex rounded px-2 py-0.5 text-xs font-medium"
                        style={{
                          backgroundColor: m.emailVerified
                            ? "var(--status-ok-bg)"
                            : "var(--status-warn-bg)",
                          color: m.emailVerified
                            ? "var(--status-ok-fg)"
                            : "var(--status-warn-fg)",
                        }}
                      >
                        {m.emailVerified ? "Verified" : "Unverified email"}
                      </span>
                    </td>

                    <td>
                      <RoleBadge role={m.role} />
                    </td>

                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {m.joinedAt.slice(0, 10)}
                    </td>

                    {canUpdateRole || canRemove ? (
                      <td>
                        {canModifyTarget ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {canUpdateRole ? (
                              <>
                                <label
                                  htmlFor={`role-select-${m.memberId}`}
                                  className="visually-hidden"
                                >
                                  Change role for {m.name}
                                </label>
                                <select
                                  id={`role-select-${m.memberId}`}
                                  value={draftRole}
                                  disabled={isPending}
                                  onChange={(e) =>
                                    setSelectedRoles((prev) => ({
                                      ...prev,
                                      [m.memberId]: e.target
                                        .value as OrganizationRole,
                                    }))
                                  }
                                  className="rounded border px-2 py-1 text-xs"
                                  style={{
                                    backgroundColor: "var(--bg-surface)",
                                    borderColor: "var(--border-strong)",
                                  }}
                                >
                                  {assignableRoles.map((r) => (
                                    <option key={r} value={r}>
                                      {ROLE_LABELS[r]}
                                    </option>
                                  ))}
                                </select>
                                {draftRole !== m.role ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => handleRoleChangeSave(m)}
                                    aria-label={`Save new role for ${m.name}`}
                                    className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                                  >
                                    Save role
                                  </button>
                                ) : null}
                              </>
                            ) : null}

                            {canRemove ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => setMemberToRemove(m)}
                                aria-label={`Remove ${m.name} from organization`}
                                className="btn-danger min-h-8 px-2.5 py-1 text-xs"
                              >
                                Remove
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <span
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {isSoleOwner
                              ? "Protected sole owner"
                              : "Protected"}
                          </span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active Pending Invitations Preview */}
      {pendingInvites.length > 0 ? (
        <section aria-labelledby="pending-invites-heading" className="space-y-3">
          <h2
            id="pending-invites-heading"
            className="m-0 text-base font-semibold"
          >
            Pending invitations ({pendingInvites.length})
          </h2>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="pending-invites-caption"
            className="table-scroll-region"
          >
            <table className="data-table">
              <caption
                id="pending-invites-caption"
                className="visually-hidden"
              >
                Active pending organization invitations
              </caption>
              <thead>
                <tr>
                  <th scope="col">Invitee email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Invited by</th>
                  <th scope="col">Expires (UTC)</th>
                  {canCancelInvite ? <th scope="col">Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {pendingInvites.map((inv) => (
                  <tr key={inv.id}>
                    <td className="font-medium">{inv.email}</td>
                    <td>
                      <RoleBadge role={inv.role} />
                    </td>
                    <td>{inv.inviterName ?? "Administrator"}</td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {inv.expiresAt.slice(0, 16).replace("T", " ")}
                    </td>
                    {canCancelInvite ? (
                      <td>
                        {canActorAssignRole(actorRole, inv.role) ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => setInviteToCancel(inv)}
                            aria-label={`Cancel invitation for ${inv.email}`}
                            className="btn-danger min-h-8 px-2.5 py-1 text-xs"
                          >
                            Cancel invitation
                          </button>
                        ) : (
                          <span
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            Owner only
                          </span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Role Reference */}
      <details
        className="rounded-lg p-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <summary className="cursor-pointer text-sm font-semibold">
          Five-role RBAC responsibility reference
        </summary>
        <dl className="m-0 mt-3 grid gap-3 text-sm sm:grid-cols-2">
          {ORGANIZATION_ROLES.map((role) => (
            <div
              key={role}
              className="rounded p-3"
              style={{ backgroundColor: "var(--bg-subtle)" }}
            >
              <dt>
                <RoleBadge role={role} />
              </dt>
              <dd
                className="m-0 mt-1.5 text-xs leading-relaxed"
                style={{ color: "var(--text-secondary)" }}
              >
                {ROLE_DESCRIPTIONS[role]}
              </dd>
            </div>
          ))}
        </dl>
      </details>

      <ConfirmDialog
        open={Boolean(memberToRemove)}
        title={
          memberToRemove
            ? `Remove ${memberToRemove.name}?`
            : "Remove organization member"
        }
        description={
          memberToRemove
            ? `${memberToRemove.email} will immediately lose access to this organization workspace and any active session bound to it.`
            : ""
        }
        confirmLabel="Remove member"
        isDanger
        isPending={isPending}
        onConfirm={confirmMemberRemoval}
        onCancel={() => setMemberToRemove(null)}
      />

      <ConfirmDialog
        open={Boolean(inviteToCancel)}
        title={
          inviteToCancel
            ? `Cancel invitation for ${inviteToCancel.email}?`
            : "Cancel invitation"
        }
        description="The invitation link will immediately stop working and cannot be accepted."
        confirmLabel="Cancel invitation"
        isDanger
        isPending={isPending}
        onConfirm={confirmCancelInvitation}
        onCancel={() => setInviteToCancel(null)}
      />
    </div>
  );
}
