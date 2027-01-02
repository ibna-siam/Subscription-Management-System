import { createAccessControl } from "better-auth/plugins/access";
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
} from "@/db/schema/auth";
import { ForbiddenError } from "@/lib/errors";

/**
 * Canonical 11 domain resources plus Better Auth's internal `member` & `invitation`
 * keys (kept strictly aligned with `members`) so native Better Auth organization
 * endpoints and application-level authorization share one single source of truth.
 */
export const permissionStatement = {
  organization: ["read", "update", "delete", "transfer_ownership"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  members: ["read", "invite", "cancel_invitation", "update_role", "remove"],
  customers: ["read", "create", "update", "archive"],
  products: ["read", "create", "update", "archive"],
  sales: ["read", "create", "update", "void"],
  subscriptions: ["read", "create", "update", "pause", "cancel"],
  renewals: ["read", "initiate", "confirm"],
  payments: ["read", "record", "refund"],
  reports: ["read", "export"],
  settings: ["read", "update", "manage_currency"],
  activity_logs: ["read"],
  resources: [
    "read",
    "create",
    "update",
    "allocate",
    "view_credentials",
    "archive",
  ],
  inventory: ["read", "create", "adjust", "archive"],
  procurement: ["read", "create", "receive", "pay", "cancel"],
  finance: [
    "read",
    "manage_accounts",
    "record_expense",
    "transfer",
    "void",
    "export",
  ],
} as const;

export type PermissionStatement = typeof permissionStatement;
export type ResourceKey = keyof PermissionStatement;
export type ActionForResource<R extends ResourceKey> =
  PermissionStatement[R][number];

export type PermissionMap = {
  [R in ResourceKey]?: ReadonlyArray<ActionForResource<R>>;
};

export const ac = createAccessControl(permissionStatement);

export const ownerRole = ac.newRole({
  organization: ["read", "update", "delete", "transfer_ownership"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  members: ["read", "invite", "cancel_invitation", "update_role", "remove"],
  customers: ["read", "create", "update", "archive"],
  products: ["read", "create", "update", "archive"],
  sales: ["read", "create", "update", "void"],
  subscriptions: ["read", "create", "update", "pause", "cancel"],
  renewals: ["read", "initiate", "confirm"],
  payments: ["read", "record", "refund"],
  reports: ["read", "export"],
  settings: ["read", "update", "manage_currency"],
  activity_logs: ["read"],
  resources: [
    "read",
    "create",
    "update",
    "allocate",
    "view_credentials",
    "archive",
  ],
  inventory: ["read", "create", "adjust", "archive"],
  procurement: ["read", "create", "receive", "pay", "cancel"],
  finance: [
    "read",
    "manage_accounts",
    "record_expense",
    "transfer",
    "void",
    "export",
  ],
});

export const adminRole = ac.newRole({
  organization: ["read", "update"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  members: ["read", "invite", "cancel_invitation", "update_role", "remove"],
  customers: ["read", "create", "update", "archive"],
  products: ["read", "create", "update", "archive"],
  sales: ["read", "create", "update", "void"],
  subscriptions: ["read", "create", "update", "pause", "cancel"],
  renewals: ["read", "initiate", "confirm"],
  payments: ["read", "record", "refund"],
  reports: ["read", "export"],
  settings: ["read", "update", "manage_currency"],
  activity_logs: ["read"],
  resources: [
    "read",
    "create",
    "update",
    "allocate",
    "view_credentials",
    "archive",
  ],
  inventory: ["read", "create", "adjust", "archive"],
  procurement: ["read", "create", "receive", "pay", "cancel"],
  finance: [
    "read",
    "manage_accounts",
    "record_expense",
    "transfer",
    "void",
    "export",
  ],
});

export const managerRole = ac.newRole({
  organization: ["read"],
  member: [],
  invitation: [],
  members: ["read"],
  customers: ["read", "create", "update", "archive"],
  products: ["read", "create", "update", "archive"],
  sales: ["read", "create", "update", "void"],
  subscriptions: ["read", "create", "update", "pause", "cancel"],
  renewals: ["read", "initiate", "confirm"],
  payments: ["read", "record", "refund"],
  reports: ["read", "export"],
  settings: ["read", "manage_currency"],
  activity_logs: [],
  resources: ["read", "create", "update", "allocate", "archive"],
  inventory: ["read", "create", "adjust", "archive"],
  procurement: ["read", "create", "receive", "pay"],
  finance: ["read", "manage_accounts", "record_expense", "transfer", "export"],
});

export const staffRole = ac.newRole({
  organization: ["read"],
  member: [],
  invitation: [],
  members: [],
  customers: ["read", "create", "update"],
  products: ["read"],
  sales: ["read", "create", "update"],
  subscriptions: ["read", "create", "update", "pause"],
  renewals: ["read", "initiate", "confirm"],
  payments: ["read", "record"],
  reports: [],
  settings: [],
  activity_logs: [],
  resources: ["read", "allocate"],
  inventory: ["read", "adjust"],
  procurement: ["read", "receive"],
  finance: ["read", "record_expense"],
});

export const viewerRole = ac.newRole({
  organization: ["read"],
  member: [],
  invitation: [],
  members: ["read"],
  customers: ["read"],
  products: ["read"],
  sales: ["read"],
  subscriptions: ["read"],
  renewals: ["read"],
  payments: ["read"],
  reports: ["read"],
  settings: ["read"],
  activity_logs: [],
  resources: ["read"],
  inventory: ["read"],
  procurement: ["read"],
  finance: ["read"],
});

export const organizationRoles = {
  owner: ownerRole,
  admin: adminRole,
  manager: managerRole,
  staff: staffRole,
  viewer: viewerRole,
} as const;

export const ROLE_RANK: Record<OrganizationRole, number> = {
  owner: 50,
  admin: 40,
  manager: 30,
  staff: 20,
  viewer: 10,
};

export const ROLE_LABELS: Record<OrganizationRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  staff: "Staff",
  viewer: "Viewer",
};

export const ROLE_DESCRIPTIONS: Record<OrganizationRole, string> = {
  owner:
    "Full organization control, including ownership transfer and organization lifecycle.",
  admin:
    "Business administration across staff, settings, exchange rates, and audit logs except ownership actions.",
  manager:
    "Operational management across exchange rates, catalog, sales, renewals, payments, and reports.",
  staff:
    "Frontline customer, sales, renewal, and payment recording access without staff or settings control.",
  viewer:
    "Read-only visibility across workspace profile, staff roster, exchange rates, and operational views.",
};

export function isOrganizationRole(value: string): value is OrganizationRole {
  return (ORGANIZATION_ROLES as readonly string[]).includes(value);
}

export function hasRolePermission(
  role: OrganizationRole,
  permissions: PermissionMap,
): boolean {
  const roleDefinition = organizationRoles[role];
  if (!roleDefinition) {
    return false;
  }

  const statements = roleDefinition.statements as Record<
    string,
    readonly string[] | undefined
  >;

  for (const [resource, actions] of Object.entries(permissions)) {
    if (!actions || actions.length === 0) continue;
    const granted = statements[resource] ?? [];
    for (const action of actions) {
      if (!granted.includes(action)) {
        return false;
      }
    }
  }

  return true;
}

export function assertRolePermission(
  role: OrganizationRole,
  permissions: PermissionMap,
  customMessage?: string,
): void {
  if (!hasRolePermission(role, permissions)) {
    throw new ForbiddenError(customMessage);
  }
}

/**
 * Prevents privilege escalation and protects higher/equal roles:
 * - `owner` can assign or manage any role (subject to separate last-owner count check).
 * - `admin` can ONLY assign/manage strictly lower roles (`manager`, `staff`, `viewer`).
 * - Lower roles (`manager`, `staff`, `viewer`) cannot assign or modify roles at all.
 */
export function canActorAssignRole(
  actorRole: OrganizationRole,
  targetRole: OrganizationRole,
): boolean {
  if (actorRole === "owner") {
    return true;
  }
  if (actorRole === "admin") {
    return ROLE_RANK[targetRole] < ROLE_RANK.admin;
  }
  return false;
}

export function canActorManageMember(
  actorRole: OrganizationRole,
  targetCurrentRole: OrganizationRole,
): boolean {
  if (actorRole === "owner") {
    return true;
  }
  if (actorRole === "admin") {
    return ROLE_RANK[targetCurrentRole] < ROLE_RANK.admin;
  }
  return false;
}

export function assertCanAssignRole(
  actorRole: OrganizationRole,
  targetRole: OrganizationRole,
): void {
  if (!canActorAssignRole(actorRole, targetRole)) {
    throw new ForbiddenError(
      `Role '${actorRole}' is not permitted to assign the '${targetRole}' role.`,
    );
  }
}

export function assertCanManageMember(
  actorRole: OrganizationRole,
  targetCurrentRole: OrganizationRole,
): void {
  if (!canActorManageMember(actorRole, targetCurrentRole)) {
    throw new ForbiddenError(
      `Role '${actorRole}' is not permitted to modify or remove a '${targetCurrentRole}' member.`,
    );
  }
}
