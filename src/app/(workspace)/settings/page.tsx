import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listSupportedCurrencies } from "@/modules/currency";
import { requireTenantContext } from "@/modules/organizations/context";
import { isBaseCurrencyLocked } from "@/modules/organizations/service";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { OrganizationSettingsForm } from "./settings-form";

export const metadata: Metadata = {
  title: "Organization Settings",
};

export default async function OrganizationSettingsPage() {
  const ctx = await requireTenantContext();
  const canRead =
    hasRolePermission(ctx.membership.role, { settings: ["read"] }) ||
    hasRolePermission(ctx.membership.role, { organization: ["update"] });

  if (!canRead) {
    redirect("/access-denied?reason=role");
  }

  const canEdit =
    hasRolePermission(ctx.membership.role, { organization: ["update"] }) &&
    hasRolePermission(ctx.membership.role, { settings: ["update"] });

  const currencies = listSupportedCurrencies({ includeExtended: true });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-semibold">Organization settings</h1>
        <p
          className="m-0 mt-1 text-sm"
          style={{ color: "var(--text-secondary)" }}
        >
          Manage profile details, contact channels, operational timezone, and
          accounting base currency governance.
        </p>
      </div>

      <OrganizationSettingsForm
        organization={{
          id: ctx.organization.id,
          name: ctx.organization.name,
          slug: ctx.organization.slug,
          logo: ctx.organization.logo,
          baseCurrency: ctx.organization.baseCurrency,
          baseCurrencyLockedAt: ctx.organization.baseCurrencyLockedAt
            ? ctx.organization.baseCurrencyLockedAt.toISOString()
            : null,
          timezone: ctx.organization.timezone,
          contactEmail: ctx.organization.contactEmail,
          contactPhone: ctx.organization.contactPhone,
          contactAddress: ctx.organization.contactAddress,
          createdAt: ctx.organization.createdAt.toISOString(),
          updatedAt: ctx.organization.updatedAt.toISOString(),
        }}
        currencies={currencies}
        canEdit={canEdit}
        baseCurrencyLocked={isBaseCurrencyLocked(ctx.organization)}
      />
    </div>
  );
}
