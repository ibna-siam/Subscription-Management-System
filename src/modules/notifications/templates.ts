import type { NotificationEvent } from "@/db/schema";
import { escapeHtml } from "@/lib/email";
import { escapeTelegramHtml, truncateTelegramText } from "./telegram";

export type NotificationTone = "info" | "success" | "warning" | "danger";

export interface NotificationDetailField {
  key: string;
  label: string;
}

export interface NotificationTemplateMeta {
  eventType: NotificationEvent;
  label: string;
  description: string;
  tone: NotificationTone;
  badgeLabel: string;
  heading: string;
  telegramIcon: string;
  defaultOffsetDays: number | null;
  defaultSubject: string;
  defaultBody: string;
  detailFields: NotificationDetailField[];
  dashboardPath: string;
}

const TONE_STYLES: Readonly<
  Record<NotificationTone, { bg: string; fg: string; border: string; accent: string }>
> = {
  info: { bg: "#eff6ff", fg: "#1d4ed8", border: "#bfdbfe", accent: "#2563eb" },
  success: { bg: "#ecfdf5", fg: "#047857", border: "#a7f3d0", accent: "#0f766e" },
  warning: { bg: "#fffbeb", fg: "#b45309", border: "#fde68a", accent: "#d97706" },
  danger: { bg: "#fef2f2", fg: "#b91c1c", border: "#fecaca", accent: "#dc2626" },
};

export const DEFAULT_NOTIFICATION_TEMPLATES: Readonly<
  Record<NotificationEvent, NotificationTemplateMeta>
> = {
  expiry_7d: {
    eventType: "expiry_7d",
    label: "7 days before expiry (Admin alert)",
    description: "Internal staff alert 7 days before a customer subscription expires.",
    tone: "warning",
    badgeLabel: "EXPIRING IN 7 DAYS",
    heading: "Subscription Renewal Approaching",
    telegramIcon: "🟡",
    defaultOffsetDays: -7,
    defaultSubject: "Renewal Reminder: {{customerName}} — {{productName}} expires in 7 days",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expires on {{expiryDate}}. Follow up manually if payment is still pending.",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "productName", label: "Product" },
      { key: "planName", label: "Plan" },
      { key: "expiryDate", label: "Expiry Date" },
      { key: "renewalAmount", label: "Expected Renewal" },
      { key: "subscriptionRef", label: "Subscription Ref" },
    ],
    dashboardPath: "/renewals",
  },
  expiry_3d: {
    eventType: "expiry_3d",
    label: "3 days before expiry (Admin alert)",
    description: "Internal staff follow-up alert 3 days prior to term end.",
    tone: "warning",
    badgeLabel: "EXPIRING IN 3 DAYS",
    heading: "Subscription Renewal Follow-Up",
    telegramIcon: "🟠",
    defaultOffsetDays: -3,
    defaultSubject: "Action Required: {{customerName}} — {{productName}} expires in 3 days",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expires in 3 days ({{expiryDate}}). Confirm renewal payment with the customer.",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "productName", label: "Product" },
      { key: "planName", label: "Plan" },
      { key: "expiryDate", label: "Expiry Date" },
      { key: "renewalAmount", label: "Expected Renewal" },
      { key: "subscriptionRef", label: "Subscription Ref" },
    ],
    dashboardPath: "/renewals",
  },
  expiry_1d: {
    eventType: "expiry_1d",
    label: "1 day before expiry (Admin alert)",
    description: "Urgent internal staff alert one day before expiration.",
    tone: "warning",
    badgeLabel: "EXPIRES TOMORROW",
    heading: "Urgent: Subscription Expires Tomorrow",
    telegramIcon: "🟠",
    defaultOffsetDays: -1,
    defaultSubject: "Urgent: {{customerName}}'s {{productName}} expires tomorrow",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expires tomorrow ({{expiryDate}}). Follow up today to avoid service interruption.",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "productName", label: "Product" },
      { key: "planName", label: "Plan" },
      { key: "expiryDate", label: "Expiry Date" },
      { key: "renewalAmount", label: "Expected Renewal" },
      { key: "subscriptionRef", label: "Subscription Ref" },
    ],
    dashboardPath: "/renewals",
  },
  expiry_today: {
    eventType: "expiry_today",
    label: "On expiry date (Admin alert)",
    description: "Internal staff alert on the calendar expiry date in the organization timezone.",
    tone: "warning",
    badgeLabel: "EXPIRES TODAY",
    heading: "Subscription Expires Today",
    telegramIcon: "🔴",
    defaultOffsetDays: 0,
    defaultSubject: "Action Required: {{customerName}}'s {{productName}} expires today",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription reaches its expiry date today ({{expiryDate}}).",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "productName", label: "Product" },
      { key: "planName", label: "Plan" },
      { key: "expiryDate", label: "Expiry Date" },
      { key: "renewalAmount", label: "Expected Renewal" },
      { key: "subscriptionRef", label: "Subscription Ref" },
    ],
    dashboardPath: "/renewals",
  },
  post_expiry: {
    eventType: "post_expiry",
    label: "After expiry (Admin alert)",
    description: "Internal staff alert after the subscription term (or grace period) has elapsed.",
    tone: "danger",
    badgeLabel: "EXPIRED",
    heading: "Subscription Has Expired",
    telegramIcon: "🔴",
    defaultOffsetDays: 1,
    defaultSubject: "Subscription Expired: {{customerName}} — {{productName}}",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expired on {{expiryDate}}. Contact the customer manually to arrange reactivation.",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "productName", label: "Product" },
      { key: "planName", label: "Plan" },
      { key: "expiryDate", label: "Expired On" },
      { key: "renewalAmount", label: "Expected Renewal" },
      { key: "subscriptionRef", label: "Subscription Ref" },
    ],
    dashboardPath: "/subscriptions",
  },
  payment_received: {
    eventType: "payment_received",
    label: "Payment received (Admin alert)",
    description: "Internal staff confirmation when a payment is recorded.",
    tone: "success",
    badgeLabel: "PAYMENT RECEIVED",
    heading: "Payment Successfully Recorded",
    telegramIcon: "🟢",
    defaultOffsetDays: null,
    defaultSubject: "Payment Received: {{customerName}} ({{paymentRef}})",
    defaultBody:
      "A customer payment has been recorded in {{orgName}}. Review the payment summary below.",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "amountPaid", label: "Amount Received" },
      { key: "paymentRef", label: "Payment Reference" },
      { key: "saleRef", label: "Sale Reference" },
      { key: "paymentMethod", label: "Payment Method" },
      { key: "receivingAccount", label: "Receiving Account" },
      { key: "remainingBalance", label: "Remaining Balance" },
    ],
    dashboardPath: "/payments",
  },
  renewal_confirmed: {
    eventType: "renewal_confirmed",
    label: "Renewal confirmed (Admin alert)",
    description: "Internal staff confirmation when a new subscription billing period is created.",
    tone: "info",
    badgeLabel: "RENEWAL CONFIRMED",
    heading: "Subscription Renewal Confirmed",
    telegramIcon: "🔵",
    defaultOffsetDays: null,
    defaultSubject: "Renewal Confirmed: {{customerName}} — {{productName}}",
    defaultBody:
      "A new billing period has been activated for {{customerName}} in {{orgName}}.",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "productName", label: "Product" },
      { key: "planName", label: "Plan" },
      { key: "newPeriodStart", label: "Period Start" },
      { key: "newPeriodEnd", label: "Period End" },
      { key: "renewalAmount", label: "Amount" },
    ],
    dashboardPath: "/subscriptions",
  },
  payment_due: {
    eventType: "payment_due",
    label: "Payment due (Admin alert)",
    description: "Internal staff alert when a renewal event awaits payment or enters past due.",
    tone: "warning",
    badgeLabel: "PAYMENT DUE",
    heading: "Outstanding Payment Due",
    telegramIcon: "🟠",
    defaultOffsetDays: null,
    defaultSubject: "Payment Due: {{customerName}} ({{amountDue}})",
    defaultBody:
      "A payment is awaiting collection from {{customerName}} in {{orgName}}. Follow up manually to complete collection.",
    detailFields: [
      { key: "customerName", label: "Customer" },
      { key: "productName", label: "Product" },
      { key: "planName", label: "Plan" },
      { key: "amountDue", label: "Amount Due" },
      { key: "dueDate", label: "Due Date" },
      { key: "saleRef", label: "Sale Reference" },
    ],
    dashboardPath: "/sales",
  },
};

export function renderNotificationTemplate(params: {
  template: string;
  variables: Record<string, string | undefined>;
  escapeValuesForHtml?: boolean;
}): string {
  return params.template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const raw = params.variables[key] ?? "";
    return params.escapeValuesForHtml ? escapeHtml(raw) : raw;
  });
}

function collectPopulatedDetails(
  meta: NotificationTemplateMeta,
  variables: Record<string, string | undefined>,
): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [];
  for (const field of meta.detailFields) {
    const raw = variables[field.key]?.trim();
    if (raw) {
      rows.push({ label: field.label, value: raw });
    }
  }
  return rows;
}

function resolveDashboardUrl(path: string): string | null {
  const base = (
    process.env.APPLICATION_URL ?? process.env.BETTER_AUTH_URL
  )?.trim();
  if (!base) return null;
  try {
    const cleanBase = base.replace(/\/$/, "");
    return new URL(path, `${cleanBase}/`).toString();
  } catch {
    return null;
  }
}

export function buildResponsiveEmailHtml(params: {
  orgName: string;
  heading: string;
  bodyText: string;
  badgeLabel?: string;
  tone?: NotificationTone;
  details?: Array<{ label: string; value: string }>;
  ctaUrl?: string | null;
  ctaLabel?: string;
}): string {
  const tone = params.tone ?? "info";
  const palette = TONE_STYLES[tone];
  const safeOrg = escapeHtml(params.orgName);
  const safeHeading = escapeHtml(params.heading);
  const safeParagraph = escapeHtml(params.bodyText).replace(/\n/g, "<br/>");
  const safeBadge = params.badgeLabel ? escapeHtml(params.badgeLabel) : null;

  const detailRows = (params.details ?? []).filter((d) => d.value.trim().length > 0);
  const detailsTableHtml =
    detailRows.length > 0
      ? [
          `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0 0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#f8fafc;">`,
          ...detailRows.map(
            (row, idx) =>
              `<tr>` +
              `<td style="padding:10px 14px;font-size:12px;font-weight:600;color:#64748b;width:42%;${idx > 0 ? "border-top:1px solid #e2e8f0;" : ""}">${escapeHtml(row.label)}</td>` +
              `<td style="padding:10px 14px;font-size:13px;font-weight:600;color:#0f172a;text-align:right;${idx > 0 ? "border-top:1px solid #e2e8f0;" : ""}">${escapeHtml(row.value)}</td>` +
              `</tr>`,
          ),
          `</table>`,
        ].join("")
      : "";

  const ctaHtml =
    params.ctaUrl && params.ctaLabel
      ? `<div style="margin:24px 0 0;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#2563eb;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;">${escapeHtml(params.ctaLabel)}</a></div>`
      : "";

  return [
    `<!doctype html>`,
    `<html lang="en">`,
    `<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>`,
    `<body style="margin:0;padding:24px 12px;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">`,
    // Brand Header
    `<tr><td style="padding:18px 24px;border-bottom:1px solid #e2e8f0;background:#ffffff;">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>`,
    `<td style="vertical-align:middle;">`,
    `<span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:7px;background:#2563eb;color:#ffffff;font-size:12px;font-weight:700;vertical-align:middle;">SL</span>`,
    `<span style="margin-left:10px;font-size:14px;font-weight:700;color:#0f172a;vertical-align:middle;">${safeOrg}</span>`,
    `</td>`,
    `<td style="text-align:right;vertical-align:middle;font-size:11px;font-weight:600;letter-spacing:0.04em;color:#64748b;text-transform:uppercase;">Admin Alert</td>`,
    `</tr></table>`,
    `</td></tr>`,
    // Accent strip
    `<tr><td style="height:3px;background:${palette.accent};font-size:0;line-height:0;">&nbsp;</td></tr>`,
    // Main Content
    `<tr><td style="padding:24px;">`,
    safeBadge
      ? `<span style="display:inline-block;margin:0 0 12px;padding:4px 10px;border-radius:999px;background:${palette.bg};border:1px solid ${palette.border};color:${palette.fg};font-size:11px;font-weight:700;letter-spacing:0.03em;">${safeBadge}</span>`
      : "",
    `<h1 style="margin:0 0 10px;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a;">${safeHeading}</h1>`,
    `<p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${safeParagraph}</p>`,
    detailsTableHtml,
    ctaHtml,
    `</td></tr>`,
    // Footer
    `<tr><td style="padding:16px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#64748b;">`,
    `Automated internal alert for <strong style="color:#334155;">${safeOrg}</strong> &middot; Subscription Ledger<br/>`,
    `Customer-facing automated messaging is disabled.`,
    `</td></tr>`,
    `</table>`,
    `</body></html>`,
  ].join("");
}

export function renderEventEmail(params: {
  eventType: NotificationEvent;
  orgName: string;
  subject: string;
  bodyText: string;
  variables: Record<string, string | undefined>;
  dashboardUrl?: string | null;
}): { subject: string; text: string; html: string } {
  const meta = DEFAULT_NOTIFICATION_TEMPLATES[params.eventType];
  const details = collectPopulatedDetails(meta, params.variables);
  const ctaUrl =
    params.dashboardUrl !== undefined
      ? params.dashboardUrl
      : resolveDashboardUrl(meta.dashboardPath);

  const plainDetailLines =
    details.length > 0
      ? ["", ...details.map((d) => `${d.label}: ${d.value}`)]
      : [];

  const text = [
    meta.heading,
    `${params.orgName} • ${meta.badgeLabel}`,
    "",
    params.bodyText,
    ...plainDetailLines,
    ...(ctaUrl ? ["", `Open dashboard: ${ctaUrl}`] : []),
    "",
    `— Automated internal alert via Subscription Ledger`,
  ].join("\n");

  const html = buildResponsiveEmailHtml({
    orgName: params.orgName,
    heading: meta.heading,
    bodyText: params.bodyText,
    badgeLabel: meta.badgeLabel,
    tone: meta.tone,
    details,
    ctaUrl,
    ctaLabel: ctaUrl ? "Open in dashboard" : undefined,
  });

  return {
    subject: params.subject,
    text,
    html,
  };
}

export function renderEventTelegram(params: {
  eventType: NotificationEvent;
  orgName: string;
  bodyText: string;
  variables: Record<string, string | undefined>;
  dashboardUrl?: string | null;
}): { text: string; html: string } {
  const meta = DEFAULT_NOTIFICATION_TEMPLATES[params.eventType];
  const details = collectPopulatedDetails(meta, params.variables);
  const ctaUrl =
    params.dashboardUrl !== undefined
      ? params.dashboardUrl
      : resolveDashboardUrl(meta.dashboardPath);

  const plainLines = [
    `${meta.heading}`,
    `${params.orgName} • ${meta.badgeLabel}`,
    "",
    params.bodyText,
    ...(details.length > 0
      ? ["", ...details.map((d) => `• ${d.label}: ${d.value}`)]
      : []),
    ...(ctaUrl ? ["", `Dashboard: ${ctaUrl}`] : []),
  ];

  const htmlLines = [
    `${meta.telegramIcon} <b>${escapeTelegramHtml(meta.heading)}</b>`,
    `<i>${escapeTelegramHtml(params.orgName)} &middot; ${escapeTelegramHtml(meta.badgeLabel)}</i>`,
    "",
    escapeTelegramHtml(params.bodyText),
    ...(details.length > 0
      ? [
          "",
          ...details.map(
            (d) =>
              `<b>${escapeTelegramHtml(d.label)}:</b> ${escapeTelegramHtml(d.value)}`,
          ),
        ]
      : []),
    ...(ctaUrl
      ? ["", `<a href="${escapeTelegramHtml(ctaUrl)}">Open in dashboard</a>`]
      : []),
    "",
    `<i>Subscription Ledger &middot; Admin alert</i>`,
  ];

  return {
    text: truncateTelegramText(plainLines.join("\n")),
    html: truncateTelegramText(htmlLines.join("\n")),
  };
}
