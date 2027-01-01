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
import { requireTenantContext } from "@/modules/organizations/context";
import { addExchangeRateEntry, RATE_SOURCES } from "./service";

export async function createExchangeRateAction(input: {
  expectedOrganizationId?: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  effectiveAt: string;
  rateSource: (typeof RATE_SOURCES)[number];
  notes?: string;
}): Promise<
  ActionResult<{
    id: string;
    baseCurrency: string;
    quoteCurrency: string;
    rate: string;
  }>
> {
  const reqHeaders = await headers();
  const correlationId = resolveCorrelationId(reqHeaders);

  try {
    const ctx = await requireTenantContext({
      headers: reqHeaders,
      expectedOrganizationId: input.expectedOrganizationId,
      permissions: { settings: ["manage_currency"] },
    });

    assertRateLimit({
      key: `fx:create:${ctx.organization.id}:${ctx.user.id}`,
      limit: 30,
      windowMs: 60_000,
    });

    const created = await addExchangeRateEntry({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorRole: ctx.membership.role,
      correlationId,
      input: {
        baseCurrency: input.baseCurrency,
        quoteCurrency: input.quoteCurrency,
        rate: input.rate,
        effectiveAt: input.effectiveAt,
        rateSource: input.rateSource,
        notes: input.notes,
      },
    });

    revalidatePath("/exchange-rates");
    revalidatePath("/dashboard");
    revalidatePath("/activity-logs");

    return actionSuccess(
      {
        id: created.id,
        baseCurrency: created.baseCurrency,
        quoteCurrency: created.quoteCurrency,
        rate: created.rate,
      },
      correlationId,
    );
  } catch (error) {
    return actionFailure(error, correlationId, {
      module: "exchange-rates",
      operation: "createExchangeRateAction",
    });
  }
}
