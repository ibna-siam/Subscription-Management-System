"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { RoleBadge } from "@/components/ui/role-badge";
import type { OrganizationRole } from "@/db/schema";
import { acceptInvitationAction } from "@/modules/rbac/actions";

export function AcceptInvitationCard({
  invitationId,
  organizationName,
  inviterName,
  inviteeEmail,
  role,
  status,
  isExpired,
  currentUserEmail,
}: {
  invitationId: string;
  organizationName: string;
  inviterName: string | null;
  inviteeEmail: string;
  role: OrganizationRole;
  status: string;
  isExpired: boolean;
  currentUserEmail: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const emailMatches =
    inviteeEmail.toLowerCase() === currentUserEmail.toLowerCase();
  const canAccept = status === "pending" && !isExpired && emailMatches;

  function handleAccept() {
    setErrorMsg(null);
    startTransition(async () => {
      const result = await acceptInvitationAction(invitationId);
      if (!result.ok) {
        setErrorMsg(result.error.message);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    });
  }

  return (
    <div
      className="space-y-5 rounded-lg p-6 sm:p-7"
      style={{
        backgroundColor: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      <div>
        <h1 className="m-0 text-xl font-semibold">Organization invitation</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          {inviterName ? `${inviterName} invited` : "You were invited"} to join{" "}
          <strong>{organizationName}</strong>.
        </p>
      </div>

      <dl
        className="m-0 grid gap-3 rounded-md p-4 text-sm sm:grid-cols-2"
        style={{ backgroundColor: "var(--bg-subtle)" }}
      >
        <div>
          <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
            Invited email
          </dt>
          <dd className="m-0 mt-0.5 font-medium">{inviteeEmail}</dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
            Assigned role
          </dt>
          <dd className="m-0 mt-1">
            <RoleBadge role={role} />
          </dd>
        </div>
      </dl>

      {!emailMatches ? (
        <AlertBanner tone="error" title="Signed-in account mismatch">
          You are currently signed in as <strong>{currentUserEmail}</strong>,
          but this invitation is bound to <strong>{inviteeEmail}</strong>. Sign
          out and sign in with {inviteeEmail} to accept.
        </AlertBanner>
      ) : null}

      {isExpired ? (
        <AlertBanner tone="warning" title="Invitation expired">
          This invitation has passed its expiration date. Ask an administrator
          of {organizationName} to send a new invitation.
        </AlertBanner>
      ) : status !== "pending" ? (
        <AlertBanner tone="info" title={`Invitation is ${status}`}>
          This invitation has already been {status}.
        </AlertBanner>
      ) : null}

      {errorMsg ? (
        <AlertBanner tone="error" title="Could not accept invitation">
          {errorMsg}
        </AlertBanner>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {canAccept ? (
          <button
            type="button"
            onClick={handleAccept}
            disabled={isPending}
            className="btn-primary"
          >
            {isPending ? "Joining organization..." : "Accept invitation"}
          </button>
        ) : null}
        <Link href="/dashboard" className="btn-secondary">
          Go to workspace
        </Link>
      </div>
    </div>
  );
}
