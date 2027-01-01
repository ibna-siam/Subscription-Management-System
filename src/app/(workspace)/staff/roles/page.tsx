import type { Metadata } from "next";
import { RoleBadge } from "@/components/ui/role-badge";
import { ORGANIZATION_ROLES } from "@/db/schema";
import { requireTenantContext } from "@/modules/organizations/context";
import {
  organizationRoles,
  permissionStatement,
  ROLE_DESCRIPTIONS,
} from "@/modules/rbac/permissions";

export const metadata: Metadata = {
  title: "Roles & Permissions",
};

const VISIBLE_RESOURCES = Object.entries(permissionStatement).filter(
  ([key]) => key !== "member" && key !== "invitation",
);

export default async function RolesPermissionsPage() {
  await requireTenantContext({
    permissions: { members: ["read"] },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="m-0 text-2xl font-bold tracking-tight">
          Roles &amp; Permissions
        </h1>
        <p className="m-0 mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Server-enforced static RBAC matrix powered by Better Auth{" "}
          <code className="font-mono text-xs">createAccessControl</code>.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {ORGANIZATION_ROLES.map((role) => (
          <div key={role} className="surface-card p-4">
            <RoleBadge role={role} />
            <p
              className="m-0 mt-2.5 text-xs leading-relaxed"
              style={{ color: "var(--text-secondary)" }}
            >
              {ROLE_DESCRIPTIONS[role]}
            </p>
          </div>
        ))}
      </div>

      <div className="table-scroll-region" tabIndex={0} role="region">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Module</th>
              {ORGANIZATION_ROLES.map((role) => (
                <th key={role} scope="col" className="capitalize">
                  {role}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {VISIBLE_RESOURCES.map(([resource]) => (
              <tr key={resource}>
                <th scope="row" className="font-semibold capitalize">
                  {resource.replace(/_/g, " ")}
                </th>
                {ORGANIZATION_ROLES.map((role) => {
                  const stmts = organizationRoles[role].statements as Record<
                    string,
                    readonly string[] | undefined
                  >;
                  const actions = stmts[resource] ?? [];
                  return (
                    <td key={role} className="text-xs">
                      {actions.length === 0 ? (
                        <span style={{ color: "var(--text-muted)" }}>None</span>
                      ) : (
                        <span className="font-mono">
                          {actions.join(", ")}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
