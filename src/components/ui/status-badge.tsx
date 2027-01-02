export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  let bg = "var(--bg-subtle)";
  let fg = "var(--text-secondary)";

  if (
    [
      "active",
      "paid",
      "delivered",
      "completed",
      "recorded",
      "fulfilled",
      "available",
      "in_stock",
      "received",
      "connected",
    ].includes(normalized)
  ) {
    bg = "var(--status-ok-bg)";
    fg = "var(--status-ok-fg)";
  } else if (
    [
      "past_due",
      "pending_payment",
      "partially_paid",
      "partially_refunded",
      "awaiting_payment",
      "pending_confirmation",
      "pending",
      "delayed",
      "retry_scheduled",
      "sent",
      "queued",
      "processing",
      "partially_allocated",
      "low_stock",
      "partially_received",
      "ordered",
      "configuration_required",
    ].includes(normalized)
  ) {
    bg = "var(--status-warn-bg)";
    fg = "var(--status-warn-fg)";
  } else if (
    [
      "expired",
      "refunded",
      "bounced",
      "complained",
      "failed_permanent",
      "dead_letter",
      "lapsed",
      "voided",
      "suspended",
      "out_of_stock",
      "connection_failed",
    ].includes(normalized)
  ) {
    bg = "var(--status-danger-bg)";
    fg = "var(--status-danger-fg)";
  } else if (
    normalized === "paused" ||
    normalized === "open" ||
    normalized === "fully_allocated" ||
    normalized === "demo"
  ) {
    bg = "var(--accent-blue-soft)";
    fg = "var(--accent-blue)";
  }

  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium capitalize"
      style={{ backgroundColor: bg, color: fg }}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}
