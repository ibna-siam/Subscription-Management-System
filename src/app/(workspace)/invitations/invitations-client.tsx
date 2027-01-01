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
  inviteStaffMemberAction,
} from "@/modules/rbac/actions";
import { canActorAssignRole, ROLE_LABELS } from "@/modules/rbac/permissions";

export interface InvitationRowView {
  id: string;
  email: string;
  role: OrganizationRole;
  effectiveStatus: "pending" | "expired" | "accepted" | "rejected" | "canceled";
  expiresAt: string;
  createdAt: string;
  inviterName: string | null;
}

const STATUS_TABS = ["all", "pending", "expired", "accepted", "canceled"] as const;

export function InvitationsClient({
  organizationId,
  actorRole,
  canInvite,
  canCancel,
  activeStatusFilter,
  invitations,
}: {
  organizationId: string;
  actorRole: OrganizationRole;
  canInvite: boolean;
  canCancel: boolean;
  activeStatusFilter: string;
  invitations: InvitationRowView[];
}) {
  const router = useRouter();
  const emailId = useId();
  const roleId = useId();

  const assignableRoles = ORGANIZATION_ROLES.filter((role) =>
    canActorAssignRole(actorRole, role),
  );

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrganizationRole>(
    assignableRoles.includes("staff")
      ? "staff"
      : (assignableRoles[0] ?? "viewer"),
  );
  const [targetCancel, setTargetCancel] = useState<InvitationRowView | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning" | "error";
    title: string;
    detail?: string;
    correlationId?: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleCreateInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await inviteStaffMemberAction({
        expectedOrganizationId: organizationId,
        email,
        role,
      });

      if (!result.ok) {
        setFeedback({
          tone: "error",
          title: "Invitation failed",
          detail: result.error.message,
          correlationId: result.error.correlationId,
        });
        return;
      }

      setEmail("");
      setFeedback({
        tone: result.warning ? "warning" : "success",
        title: result.data.emailDelivered
          ? "Invitation email dispatched"
          : "Invitation recorded (email provider not configured)",
        detail: result.warning,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  function handleConfirmCancel() {
    if (!targetCancel) return;
    const target = targetCancel;
    setFeedback(null);

    startTransition(async () => {
      const result = await cancelStaffInvitationAction({
        expectedOrganizationId: organizationId,
        invitationId: target.id,
      });
      setTargetCancel(null);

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
        title: `Invitation for ${target.email} canceled`,
        correlationId: result.correlationId,
      });
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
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
          aria-labelledby="new-invite-heading"
          className="rounded-lg p-5 sm:p-6"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <h2 id="new-invite-heading" className="m-0 text-base font-semibold">
            Issue new invitation
          </h2>
          <form
            onSubmit={handleCreateInvite}
            className="mt-4 grid gap-4 sm:grid-cols-12 sm:items-end"
          >
            <div className="flex flex-col gap-1 sm:col-span-6">
              <label htmlFor={emailId} className="text-sm font-medium">
                Invitee email<span aria-hidden="true"> *</span>
              </label>
              <input
                id={emailId}
                name="email"
                type="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                disabled={isPending}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field-input"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-3">
              <label htmlFor={roleId} className="text-sm font-medium">
                Role<span aria-hidden="true"> *</span>
              </label>
              <select
                id={roleId}
                name="role"
                disabled={isPending}
                value={role}
                onChange={(e) => setRole(e.target.value as OrganizationRole)}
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

      <nav aria-label="Filter invitations by status">
        <ul className="m-0 flex flex-wrap gap-2 list-none p-0" role="list">
          {STATUS_TABS.map((tab) => {
            const isSelected = activeStatusFilter === tab;
            const href =
              tab === "all" ? "/invitations" : `/invitations?status=${tab}`;
            return (
              <li key={tab}>
                <Link
                  href={href}
                  aria-current={isSelected ? "page" : undefined}
                  className="inline-flex min-h-9 items-center rounded-md px-3 py-1.5 text-xs font-semibold capitalize no-underline"
                  style={{
                    backgroundColor: isSelected
                      ? "var(--accent)"
                      : "var(--bg-surface)",
                    color: isSelected
                      ? "var(--accent-fg)"
                      : "var(--text-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  {tab}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {invitations.length === 0 ? (
        <div
          className="rounded-lg p-8 text-center text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          No invitations match the selected status filter.
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="invitations-caption"
          className="table-scroll-region"
        >
          <table className="data-table">
            <caption id="invitations-caption" className="visually-hidden">
              Organization invitations and expiration status
            </caption>
            <thead>
              <tr>
                <th scope="col">Invitee email</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Invited by</th>
                <th scope="col">Issued (UTC)</th>
                <th scope="col">Expires (UTC)</th>
                {canCancel ? <th scope="col">Action</th> : null}
              </tr>
            </thead>
            <tbody>
              {invitations.map((inv) => {
                const statusStyle =
                  inv.effectiveStatus === "accepted"
                    ? {
                        bg: "var(--status-ok-bg)",
                        fg: "var(--status-ok-fg)",
                      }
                    : inv.effectiveStatus === "pending"
                      ? {
                          bg: "var(--accent-soft)",
                          fg: "var(--accent)",
                        }
                      : inv.effectiveStatus === "expired"
                        ? {
                            bg: "var(--status-warn-bg)",
                            fg: "var(--status-warn-fg)",
                          }
                        : {
                            bg: "var(--bg-subtle)",
                            fg: "var(--text-muted)",
                          };

                return (
                  <tr key={inv.id}>
                    <th scope="row" className="font-medium">
                      {inv.email}
                    </th>
                    <td>
                      <RoleBadge role={inv.role} />
                    </td>
                    <td>
                      <span
                        className="inline-flex rounded px-2 py-0.5 text-xs font-semibold capitalize"
                        style={{
                          backgroundColor: statusStyle.bg,
                          color: statusStyle.fg,
                        }}
                      >
                        {inv.effectiveStatus}
                      </span>
                    </td>
                    <td>{inv.inviterName ?? "Administrator"}</td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {inv.createdAt.slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {inv.expiresAt.slice(0, 16).replace("T", " ")}
                    </td>
                    {canCancel ? (
                      <td>
                        {inv.effectiveStatus === "pending" &&
                        canActorAssignRole(actorRole, inv.role) ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => setTargetCancel(inv)}
                            aria-label={`Cancel invitation for ${inv.email}`}
                            className="btn-danger min-h-8 px-2.5 py-1 text-xs"
                          >
                            Cancel
                          </button>
                        ) : (
                          <span
                            className="text-xs"
                            style={{ color: "var(--text-muted)" }}
                          >
                            —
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
      )}

      <ConfirmDialog
        open={Boolean(targetCancel)}
        title={
          targetCancel
            ? `Cancel invitation for ${targetCancel.email}?`
            : "Cancel invitation"
        }
        description="Once canceled, the recipient will not be able to join using this invitation."
        confirmLabel="Cancel invitation"
        isDanger
        isPending={isPending}
        onConfirm={handleConfirmCancel}
        onCancel={() => setTargetCancel(null)}
      />
    </div>
  );
}
