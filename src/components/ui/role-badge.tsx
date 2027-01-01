import type { OrganizationRole } from "@/db/schema";
import { ROLE_LABELS } from "@/modules/rbac/permissions";

const ROLE_STYLES: Record<
  OrganizationRole,
  { bg: string; fg: string; border: string }
> = {
  owner: {
    bg: "var(--accent-soft)",
    fg: "var(--accent)",
    border: "var(--accent)",
  },
  admin: {
    bg: "var(--status-ok-bg)",
    fg: "var(--status-ok-fg)",
    border: "var(--status-ok-fg)",
  },
  manager: {
    bg: "var(--status-warn-bg)",
    fg: "var(--status-warn-fg)",
    border: "var(--status-warn-fg)",
  },
  staff: {
    bg: "var(--bg-subtle)",
    fg: "var(--text-primary)",
    border: "var(--border-strong)",
  },
  viewer: {
    bg: "var(--bg-subtle)",
    fg: "var(--text-secondary)",
    border: "var(--border-subtle)",
  },
};

export function RoleBadge({ role }: { role: OrganizationRole }) {
  const style = ROLE_STYLES[role];
  return (
    <span
      className="inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold"
      style={{
        backgroundColor: style.bg,
        color: style.fg,
        border: `1px solid ${style.border}`,
      }}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}
