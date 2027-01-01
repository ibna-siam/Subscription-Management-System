import type { ReactNode } from "react";

export type AlertTone = "info" | "success" | "warning" | "error";

export interface AlertBannerProps {
  tone: AlertTone;
  title: string;
  children?: ReactNode;
  correlationId?: string;
}

const TONE_STYLES: Record<AlertTone, { bg: string; fg: string; border: string }> = {
  info: {
    bg: "var(--accent-soft)",
    fg: "var(--text-primary)",
    border: "var(--accent)",
  },
  success: {
    bg: "var(--status-ok-bg)",
    fg: "var(--status-ok-fg)",
    border: "var(--status-ok-fg)",
  },
  warning: {
    bg: "var(--status-warn-bg)",
    fg: "var(--status-warn-fg)",
    border: "var(--status-warn-fg)",
  },
  error: {
    bg: "var(--status-danger-bg)",
    fg: "var(--status-danger-fg)",
    border: "var(--status-danger-fg)",
  },
};

export function AlertBanner({
  tone,
  title,
  children,
  correlationId,
}: AlertBannerProps) {
  const style = TONE_STYLES[tone];
  const isAssertive = tone === "error";

  return (
    <div
      role={isAssertive ? "alert" : "status"}
      aria-live={isAssertive ? "assertive" : "polite"}
      className="rounded-md px-4 py-3 text-sm"
      style={{
        backgroundColor: style.bg,
        color: style.fg,
        border: `1px solid ${style.border}`,
      }}
    >
      <p className="m-0 font-semibold">{title}</p>
      {children ? <div className="mt-1 leading-relaxed">{children}</div> : null}
      {correlationId ? (
        <p className="mt-1.5 mb-0 font-mono text-xs opacity-85">
          Reference ID: {correlationId}
        </p>
      ) : null}
    </div>
  );
}
