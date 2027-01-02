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

  const canAllocate = hasRolePermission(ctx.membership.role, { resources: ["allocate"] });

  let detail;
  let allocatableSubs: Awaited<
    ReturnType<typeof listAllocatableSubscriptionsForTenant>
  > = [];
  try {
    detail = await getDigitalAccountDetailForTenant({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      accountId: id,
    });
    if (canAllocate) {
      allocatableSubs = await listAllocatableSubscriptionsForTenant({
        organizationId: ctx.organization.id,
        actorRole: ctx.membership.role,
        productId: detail.account.productId,
      });
    }
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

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
