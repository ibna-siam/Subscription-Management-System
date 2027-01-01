import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getOptionalSessionContext } from "@/modules/organizations/context";
import { isOrganizationRole } from "@/modules/rbac/permissions";
import { getInvitationForAcceptance } from "@/modules/rbac/staff-service";
import { AcceptInvitationCard } from "./accept-invitation-card";

export const metadata: Metadata = {
  title: "Accept Invitation",
};

export const dynamic = "force-dynamic";

export default async function AcceptInvitationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const nextUrl = `/accept-invitation/${encodeURIComponent(id)}`;

  const sessionCtx = await getOptionalSessionContext();
  if (!sessionCtx) {
    redirect(`/login?next=${encodeURIComponent(nextUrl)}`);
  }

  const record = await getInvitationForAcceptance(id);
  if (!record || !isOrganizationRole(record.invite.role)) {
    notFound();
  }

  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-4 py-12"
    >
      <AcceptInvitationCard
        invitationId={record.invite.id}
        organizationName={record.orgName}
        inviterName={record.inviterName}
        inviteeEmail={record.invite.email}
        role={record.invite.role}
        status={record.invite.status}
        isExpired={record.isExpired}
        currentUserEmail={sessionCtx.user.email}
      />
    </main>
  );
}
