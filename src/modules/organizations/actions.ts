"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  type ActionResult,
  actionFailure,
  actionSuccess,
} from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { assertRateLimit } from "@/lib/rate-limit";
import {
  requireAuthenticatedSession,
  requireTenantContext,
} from "./context";
import {
  createOrganizationWithOwner,
  switchActiveOrganizationForSession,
  updateOrganizationSettings,
} from "./service";

export async function createOrganizationAction(input: {
  name: string;
  slug: string;
  baseCurrency: string;
  timezone: string;
  logo?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactAddress?: string;
}): Promise<ActionResult<{ id: string; slug: string; name: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const sessionCtx = await requireAuthenticatedSession({
      headers: reqHeaders,
    });

    assertRateLimit({
      key: `org:create:${sessionCtx.user.id}`,
      limit: 10,
      windowMs: 60_000,
    });

    const created = await createOrganizationWithOwner({
      actorUserId: sessionCtx.user.id,
      sessionId: sessionCtx.session.id,
      correlationId,
      input,
    });

    revalidatePath("/", "layout");
    return actionSuccess(
      { id: created.id, slug: created.slug, name: created.name },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "organizations",
      operation: "createOrganizationAction",
    });
  }
}

export async function switchOrganizationAction(
  targetOrganizationId: string,
): Promise<ActionResult<{ activeOrganizationId: string; name: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const sessionCtx = await requireAuthenticatedSession({
      headers: reqHeaders,
    });

    assertRateLimit({
      key: `org:switch:${sessionCtx.user.id}`,
      limit: 30,
      windowMs: 60_000,
    });

    const switched = await switchActiveOrganizationForSession({
      actorUserId: sessionCtx.user.id,
      sessionId: sessionCtx.session.id,
      targetOrganizationId,
      correlationId,
    });

    revalidatePath("/", "layout");
    return actionSuccess(
      { activeOrganizationId: switched.id, name: switched.name },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "organizations",
      operation: "switchOrganizationAction",
    });
  }
}

export async function updateOrganizationSettingsAction(input: {
  expectedOrganizationId?: string;
  name: string;
  baseCurrency: string;
  timezone: string;
  logo?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactAddress?: string;
}): Promise<ActionResult<{ id: string; baseCurrency: string; timezone: string }>> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: {
        organization: ["update"],
        settings: ["update"],
      },
    });

    const updated = await updateOrganizationSettings({
      ctx,
      input,
    });

    revalidatePath("/settings");
    revalidatePath("/dashboard");
    revalidatePath("/", "layout");

    return actionSuccess(
      {
        id: updated.id,
        baseCurrency: updated.baseCurrency,
        timezone: updated.timezone,
      },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "organizations",
      operation: "updateOrganizationSettingsAction",
    });
  }
}
