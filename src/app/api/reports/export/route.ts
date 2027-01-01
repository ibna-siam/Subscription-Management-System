import type { NextRequest } from "next/server";
import { apiJsonError } from "@/lib/api-response";
import { resolveCorrelationId } from "@/lib/correlation";
import { requireTenantContext } from "@/modules/organizations/context";
import { generateReportCsv } from "@/modules/reports/service";

export async function GET(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  try {
    const ctx = await requireTenantContext({
      headers: request.headers,
      permissions: { reports: ["export"] },
    });
    const reportType =
      request.nextUrl.searchParams.get("type")?.trim() || "currency-summary";
    const { filename, csv } = await generateReportCsv({
      organizationId: ctx.organization.id,
      actorRole: ctx.membership.role,
      reportType,
    });

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Correlation-Id": correlationId,
      },
    });
  } catch (error) {
    return apiJsonError(error, correlationId, { route: "reports-export" });
  }
}
