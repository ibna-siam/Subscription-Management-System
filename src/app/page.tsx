import { redirect } from "next/navigation";
import {
  getOptionalSessionContext,
  resolveTenantContextFromSession,
} from "@/modules/organizations/context";
import { listUserOrganizations } from "@/modules/organizations/service";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const sessionCtx = await getOptionalSessionContext();
  if (!sessionCtx) {
    redirect("/login");
  }

  if (sessionCtx.session.activeOrganizationId) {
    try {
      await resolveTenantContextFromSession(sessionCtx);
      redirect("/dashboard");
    } catch {
      // Stale or revoked activeOrganizationId falls through to membership check
    }
  }

  const memberships = await listUserOrganizations(sessionCtx.user.id);
  if (memberships.length === 0) {
    redirect("/onboarding");
  }

  redirect("/onboarding");
}
