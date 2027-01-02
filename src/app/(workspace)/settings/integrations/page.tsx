import type { Metadata } from "next";
import { isCredentialVaultConfigured } from "@/lib/credential-vault";
import { listOrganizationIntegrationsForTenant } from "@/modules/integrations/service";
import { requireTenantContext } from "@/modules/organizations/context";
import { hasRolePermission } from "@/modules/rbac/permissions";
import { IntegrationsClient } from "./integrations-client";

export const metadata: Metadata = {
  title: "Integrations (BYOK)",
};

export default async function IntegrationsSettingsPage() {
  const ctx = await requireTenantContext({
    permissions: { settings: ["read"] },
  });

  const integrations = await listOrganizationIntegrationsForTenant({
    organizationId: ctx.organization.id,
    actorRole: ctx.membership.role,
  });

  return (
    <IntegrationsClient
      organizationName={ctx.organization.name}
      integrations={integrations.map((i) => ({
        provider: i.provider,
        status: i.status,
        isEnabled: i.isEnabled,
        isDemoSimulated: i.isDemoSimulated,
        maskedSecret: i.maskedSecret,
        hasWebhookSecret: i.hasWebhookSecret,
        config: i.config,
        lastTestedAt: i.lastTestedAt?.toISOString().slice(0, 16).replace("T", " ") ?? null,
        lastTestStatus: i.lastTestStatus,
        lastTestError: i.lastTestError,
        lastDeliveredAt:
          i.lastDeliveredAt?.toISOString().slice(0, 16).replace("T", " ") ?? null,
      }))}
      canManage={hasRolePermission(ctx.membership.role, {
        settings: ["update"],
      })}
      vaultConfigured={isCredentialVaultConfigured()}
    />
  );
}
