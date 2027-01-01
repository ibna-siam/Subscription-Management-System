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
    label: "7 days before expiry",
    description: "First renewal notice before a subscription term ends.",
    defaultOffsetDays: -7,
    defaultSubject: "Reminder: {{productName}} renews in 7 days",
    defaultBody:
      "Your {{productName}} ({{planName}}) subscription with {{orgName}} for {{customerName}} expires on {{expiryDate}}. Renewal amount: {{renewalAmount}}.",
  },
  expiry_3d: {
    eventType: "expiry_3d",
    label: "3 days before expiry",
    description: "Follow-up notice three days prior to term end.",
    defaultOffsetDays: -3,
    defaultSubject: "3 days left on your {{productName}} subscription",
    defaultBody:
      "Your {{productName}} ({{planName}}) subscription for {{customerName}} expires in 3 days ({{expiryDate}}). Renewal amount: {{renewalAmount}}.",
  },
  expiry_1d: {
    eventType: "expiry_1d",
    label: "1 day before expiry",
    description: "Urgent reminder one day before expiration.",
    defaultOffsetDays: -1,
    defaultSubject: "Action needed: {{productName}} expires tomorrow",
    defaultBody:
      "Your {{productName}} ({{planName}}) subscription for {{customerName}} expires tomorrow ({{expiryDate}}). Confirm renewal payment of {{renewalAmount}} to avoid interruption.",
  },
  expiry_today: {
    eventType: "expiry_today",
    label: "On expiry date",
    description: "Sent on the calendar expiry date in the organization timezone.",
    defaultOffsetDays: 0,
    defaultSubject: "Your {{productName}} subscription expires today",
    defaultBody:
      "Your {{productName}} ({{planName}}) subscription for {{customerName}} expires today ({{expiryDate}}). Contact {{orgName}} to renew ({{renewalAmount}}).",
  },
  post_expiry: {
    eventType: "post_expiry",
    label: "After expiry",
    description: "Sent after the subscription term (or grace period) has elapsed.",
    defaultOffsetDays: 1,
    defaultSubject: "Your {{productName}} subscription has expired",
    defaultBody:
      "Your {{productName}} ({{planName}}) subscription for {{customerName}} expired on {{expiryDate}}. Contact {{orgName}} anytime to reactivate ({{renewalAmount}}).",
  },
  payment_received: {
    eventType: "payment_received",
    label: "Payment received",
    description: "Immediate receipt notification when a payment is recorded.",
    defaultOffsetDays: null,
    defaultSubject: "Payment received — {{orgName}} ({{paymentRef}})",
    defaultBody:
      "Payment received for {{customerName}}: {{amountPaid}} (Ref: {{paymentRef}}) on sale {{saleRef}}. Remaining balance: {{remainingBalance}}.",
  },
  renewal_confirmed: {
    eventType: "renewal_confirmed",
    label: "Renewal confirmed",
    description: "Sent when a new subscription billing period is created.",
    defaultOffsetDays: null,
    defaultSubject: "Renewal confirmed: {{productName}} ({{planName}})",
    defaultBody:
      "Renewal confirmed for {{customerName}}: {{productName}} ({{planName}}) is now active from {{newPeriodStart}} to {{newPeriodEnd}}.",
  },
  payment_due: {
    eventType: "payment_due",
    label: "Payment due",
    description: "Sent when a renewal event awaits payment or enters past due.",
    defaultOffsetDays: null,
    defaultSubject: "Payment due for {{productName}} — {{amountDue}}",
    defaultBody:
      "Payment of {{amountDue}} is due for {{customerName}} on {{productName}} ({{planName}}) by {{dueDate}}. Contact {{orgName}} once paid.",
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
