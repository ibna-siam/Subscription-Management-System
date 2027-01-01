export const COMMON_TIMEZONES: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "UTC", label: "UTC (Coordinated Universal Time)" },
  { value: "Asia/Dhaka", label: "Asia/Dhaka (GMT+06:00 — Bangladesh)" },
  { value: "Asia/Kolkata", label: "Asia/Kolkata (GMT+05:30 — India)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (GMT+09:00 — Japan)" },
  { value: "Asia/Dubai", label: "Asia/Dubai (GMT+04:00 — UAE)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (GMT+08:00 — Singapore)" },
  { value: "Europe/London", label: "Europe/London (UK)" },
  { value: "Europe/Berlin", label: "Europe/Berlin (Central Europe)" },
  { value: "Europe/Paris", label: "Europe/Paris (Central Europe)" },
  { value: "America/New_York", label: "America/New_York (US Eastern)" },
  { value: "America/Chicago", label: "America/Chicago (US Central)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (US Pacific)" },
  { value: "Australia/Sydney", label: "Australia/Sydney (Australia Eastern)" },
];

const supportedSet: ReadonlySet<string> = (() => {
  try {
    const values = Intl.supportedValuesOf("timeZone");
    return new Set(["UTC", ...values]);
  } catch {
    return new Set(COMMON_TIMEZONES.map((tz) => tz.value));
  }
})();

export function isValidTimezone(tz: string): boolean {
  const trimmed = tz.trim();
  if (!trimmed) return false;
  if (supportedSet.has(trimmed)) return true;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}
