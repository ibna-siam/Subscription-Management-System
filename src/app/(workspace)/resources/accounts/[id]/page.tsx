import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NotFoundError } from "@/lib/errors";
import { formatMoneyDisplay } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import {
  getDigitalAccountDetailForTenant,
  listAllocatableSubscriptionsForTenant,
} from "@/modules/resources/service";
import { AccountDetailClient } from "./account-detail-client";

export const metadata: Metadata = {
  title: "Digital Account Detail",
};

export default async function DigitalAccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireTenantContext({
    permissions: { resources: ["read"] },
  });
  const { id } = await params;

  let detail;
  try {
    detail = await getDigitalAccountDetailForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      accountId: id,
    });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const canAllocate = hasRolePermission(ctx.membership.role, { resources: ["allocate"] });
  const allocatableSubs = canAllocate
    ? await listAllocatableSubscriptionsForTenant({
        organizationId: ctx.organization.id,
        actorRole: ctx.membership.role,
      })
    : [];

  return (
    <AccountDetailClient
      account={{
        ...detail.account,
        purchaseCostDisplay:
          detail.account.purchaseCostMinor !== null &&
          detail.account.purchaseCurrency
            ? formatMoneyDisplay(
                detail.account.purchaseCostMinor,
                detail.account.purchaseCurrency,
              )
            : null,
        expiresAt: detail.account.expiresAt?.toISOString().slice(0, 10) ?? null,
        purchasedAt:
          detail.account.purchasedAt?.toISOString().slice(0, 10) ?? null,
      }}
      allocations={detail.allocations.map((al) => ({
        ...al,
        startsAt: al.startsAt.toISOString().slice(0, 10),
        endsAt: al.endsAt?.toISOString().slice(0, 10) ?? null,
        releasedAt: al.releasedAt?.toISOString().slice(0, 10) ?? null,
      }))}
      allocatableSubscriptions={allocatableSubs}
      canAllocate={canAllocate}
      canViewCredentials={hasRolePermission(ctx.membership.role, {
        resources: ["view_credentials"],
      })}
    />
  );
}
