/**
 * DEVELOPMENT-ONLY synthetic preview dataset for visual inspection of the
 * FlowHub-inspired SaaS UI when live Neon credentials are not yet configured.
 *
 * STRICT SAFETY GUARANTEE:
 * - Never imported as a production data fallback.
 * - Never performs database writes.
 * - Every value is clearly labeled as synthetic preview data.
 */
export const PREVIEW_ORG = {
  name: "Acme Digital Ops (Preview)",
  slug: "acme-preview",
  baseCurrency: "USD",
  timezone: "Asia/Dhaka",
  role: "owner" as const,
};

export const PREVIEW_KPIS = [
  {
    label: "Active Subscriptions",
    value: "148",
    note: "12 due in next 7 days",
    tone: "blue" as const,
  },
  {
    label: "Expiring Soon (7d)",
    value: "12",
    note: "4 manual · 8 auto-workflow",
    tone: "warn" as const,
  },
  {
    label: "Pending Balances",
    value: "$1,420.00 USD",
    note: "৳18,500.00 BDT separate",
    tone: "teal" as const,
  },
  {
    label: "Total Customers",
    value: "94",
    note: "61 Telegram linked",
    tone: "neutral" as const,
  },
];

export const PREVIEW_RENEWAL_QUEUE = [
  {
    id: "sub_pv_01",
    customer: "Rafiq Hasan",
    company: "Northstar Studio",
    product: "ChatGPT Team Seat",
    plan: "Monthly (1 mo)",
    status: "past_due",
    dueDate: "2027-01-01",
    daysLabel: "Due today",
    amount: "$30.00 USD",
    upstream: true,
    channel: "Telegram",
  },
  {
    id: "sub_pv_02",
    customer: "Nadia Karim",
    company: "PixelCraft BD",
    product: "Adobe Creative Cloud",
    plan: "Quarterly (3 mo)",
    status: "active",
    dueDate: "2027-01-02",
    daysLabel: "In 1 day",
    amount: "৳16,500.00 BDT",
    upstream: true,
    channel: "Email + TG",
  },
  {
    id: "sub_pv_03",
    customer: "Tanvir Ahmed",
    company: "CloudDesk LLC",
    product: "Cursor Business",
    plan: "Monthly (1 mo)",
    status: "active",
    dueDate: "2027-01-04",
    daysLabel: "In 3 days",
    amount: "$40.00 USD",
    upstream: true,
    channel: "Email",
  },
  {
    id: "sub_pv_04",
    customer: "Farhana Islam",
    company: "FitCore Gym",
    product: "Annual Membership",
    plan: "Yearly (12 mo)",
    status: "active",
    dueDate: "2027-01-08",
    daysLabel: "In 7 days",
    amount: "৳24,000.00 BDT",
    upstream: false,
    channel: "Telegram",
  },
];

export const PREVIEW_CURRENCY_SUMMARY = [
  {
    currency: "USD",
    gross: "$8,460.00",
    collected: "$7,040.00",
    refunded: "$120.00",
    net: "$6,920.00",
    outstanding: "$1,420.00",
  },
  {
    currency: "BDT",
    gross: "৳214,000.00",
    collected: "৳195,500.00",
    refunded: "৳3,500.00",
    net: "৳192,000.00",
    outstanding: "৳18,500.00",
  },
];

export const PREVIEW_NOTIFICATIONS = [
  {
    id: "ntf_1",
    event: "expiry_1d",
    channel: "telegram",
    recipient: "tg:918273645",
    status: "delivered",
    time: "10:14 UTC",
  },
  {
    id: "ntf_2",
    event: "payment_received",
    channel: "email",
    recipient: "nadia@pixelcraft.example",
    status: "sent",
    time: "09:42 UTC",
  },
  {
    id: "ntf_3",
    event: "expiry_3d",
    channel: "email",
    recipient: "tanvir@clouddesk.example",
    status: "retry_scheduled",
    time: "08:30 UTC",
  },
];
