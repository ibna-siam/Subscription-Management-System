import type { NotificationEvent } from "@/db/schema";
import { escapeHtml } from "@/lib/email";

export interface NotificationTemplateMeta {
  eventType: NotificationEvent;
  label: string;
  description: string;
  defaultOffsetDays: number | null;
  defaultSubject: string;
  defaultBody: string;
}

export const DEFAULT_NOTIFICATION_TEMPLATES: Readonly<
  Record<NotificationEvent, NotificationTemplateMeta>
> = {
  expiry_7d: {
    eventType: "expiry_7d",
    label: "7 days before expiry (Admin alert)",
    description: "Internal staff alert 7 days before a customer subscription expires.",
    defaultOffsetDays: -7,
    defaultSubject: "Admin alert: {{customerName}} — {{productName}} expires in 7 days",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription in {{orgName}} expires on {{expiryDate}}. Expected renewal: {{renewalAmount}}. Contact the customer manually if needed.",
  },
  expiry_3d: {
    eventType: "expiry_3d",
    label: "3 days before expiry (Admin alert)",
    description: "Internal staff follow-up alert 3 days prior to term end.",
    defaultOffsetDays: -3,
    defaultSubject: "Admin alert: {{customerName}} — {{productName}} expires in 3 days",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expires in 3 days ({{expiryDate}}). Expected renewal: {{renewalAmount}}.",
  },
  expiry_1d: {
    eventType: "expiry_1d",
    label: "1 day before expiry (Admin alert)",
    description: "Urgent internal staff alert one day before expiration.",
    defaultOffsetDays: -1,
    defaultSubject: "Action needed: {{customerName}}'s {{productName}} expires tomorrow",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expires tomorrow ({{expiryDate}}). Expected renewal: {{renewalAmount}}. Follow up manually to confirm payment.",
  },
  expiry_today: {
    eventType: "expiry_today",
    label: "On expiry date (Admin alert)",
    description: "Internal staff alert on the calendar expiry date in the organization timezone.",
    defaultOffsetDays: 0,
    defaultSubject: "Admin alert: {{customerName}}'s {{productName}} expires today",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expires today ({{expiryDate}}). Expected renewal: {{renewalAmount}}.",
  },
  post_expiry: {
    eventType: "post_expiry",
    label: "After expiry (Admin alert)",
    description: "Internal staff alert after the subscription term (or grace period) has elapsed.",
    defaultOffsetDays: 1,
    defaultSubject: "Admin alert: {{customerName}}'s {{productName}} has expired",
    defaultBody:
      "Customer {{customerName}}'s {{productName}} ({{planName}}) subscription expired on {{expiryDate}}. Expected renewal: {{renewalAmount}}. Contact the customer manually to reactivate.",
  },
  payment_received: {
    eventType: "payment_received",
    label: "Payment received (Admin alert)",
    description: "Internal staff confirmation when a payment is recorded.",
    defaultOffsetDays: null,
    defaultSubject: "Payment recorded — {{customerName}} ({{paymentRef}})",
    defaultBody:
      "Payment recorded in {{orgName}} for {{customerName}}: {{amountPaid}} (Ref: {{paymentRef}}) on sale {{saleRef}}. Remaining balance: {{remainingBalance}}.",
  },
  renewal_confirmed: {
    eventType: "renewal_confirmed",
    label: "Renewal confirmed (Admin alert)",
    description: "Internal staff confirmation when a new subscription billing period is created.",
    defaultOffsetDays: null,
    defaultSubject: "Renewal confirmed — {{customerName}} ({{productName}})",
    defaultBody:
      "Renewal confirmed for {{customerName}}: {{productName}} ({{planName}}) is active from {{newPeriodStart}} to {{newPeriodEnd}}.",
  },
  payment_due: {
    eventType: "payment_due",
    label: "Payment due (Admin alert)",
    description: "Internal staff alert when a renewal event awaits payment or enters past due.",
    defaultOffsetDays: null,
    defaultSubject: "Payment due — {{customerName}} ({{amountDue}})",
    defaultBody:
      "Payment of {{amountDue}} is due from {{customerName}} on {{productName}} ({{planName}}) by {{dueDate}}. Follow up manually with the customer.",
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

export function buildResponsiveEmailHtml(params: {
  orgName: string;
  heading: string;
  bodyText: string;
}): string {
  const safeOrg = escapeHtml(params.orgName);
  const safeHeading = escapeHtml(params.heading);
  const safeParagraph = escapeHtml(params.bodyText).replace(/\n/g, "<br/>");

  return [
    `<!doctype html>`,
    `<html lang="en"><body style="margin:0;padding:24px;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#111827;">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">`,
    `<tr><td style="padding:18px 24px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:600;color:#0f766e;">${safeOrg}</td></tr>`,
    `<tr><td style="padding:24px;">`,
    `<h1 style="margin:0 0 12px;font-size:18px;line-height:1.35;color:#0f172a;">${safeHeading}</h1>`,
    `<p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${safeParagraph}</p>`,
    `</td></tr>`,
    `<tr><td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">Sent by ${safeOrg} via Subscription Ledger.</td></tr>`,
    `</table></body></html>`,
  ].join("");
}
