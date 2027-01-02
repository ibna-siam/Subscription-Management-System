import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { isEmailDeliveryConfigured } from "@/lib/env";
import {
  getOptionalSessionContext,
  resolveTenantContextFromSession,
} from "@/modules/organizations/context";
import { listUserOrganizations } from "@/modules/organizations/service";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const sessionCtx = await getOptionalSessionContext();
  if (!sessionCtx) {
    redirect("/login");
  }

  if (!sessionCtx.user.emailVerified) {
    redirect(
      `/verify-email?email=${encodeURIComponent(sessionCtx.user.email)}&reason=required`,
    );
  }

  let tenantCtx;
  let memberships;
  try {
    [tenantCtx, memberships] = await Promise.all([
      resolveTenantContextFromSession(sessionCtx),
      listUserOrganizations(sessionCtx.user.id),
    ]);
  } catch {
    redirect("/onboarding");
  }

  const switcherOptions = memberships.map((m) => ({
    id: m.organization.id,
    name: m.organization.name,
    slug: m.organization.slug,
    baseCurrency: m.organization.baseCurrency,
    role: m.role,
  }));

  const activeOrg = {
    id: tenantCtx.organization.id,
    name: tenantCtx.organization.name,
    slug: tenantCtx.organization.slug,
    baseCurrency: tenantCtx.organization.baseCurrency,
    timezone: tenantCtx.organization.timezone,
    role: tenantCtx.membership.role,
  };

  return (
    <AppShell
      user={{
        name: tenantCtx.user.name,
        email: tenantCtx.user.email,
      }}
      activeOrg={activeOrg}
      organizations={switcherOptions}
      emailConfigured={isEmailDeliveryConfigured()}
    >
      {children}
    </AppShell>
  );
}
