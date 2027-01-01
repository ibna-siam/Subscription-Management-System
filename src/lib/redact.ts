const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|authorization|cookie|set-cookie|api[_-]?key|database[_-]?url|credential|private[_-]?key/i;

const INLINE_SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]"],
  [
    /postgres(?:ql)?:\/\/([^:\s/]+):([^@\s]+)@/gi,
    "postgresql://[REDACTED]:[REDACTED]@",
  ],
  [/\bre_[A-Za-z0-9_]{8,}\b/g, "re_[REDACTED]"],
];

export const REDACTED_VALUE = "[REDACTED]";

function redactStringValue(input: string): string {
  let sanitized = input;
  for (const [pattern, replacement] of INLINE_SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized;
}

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

export function redactSensitiveData<T>(value: T, depth = 0): T {
  if (depth > 8) {
    return "[MAX_DEPTH]" as unknown as T;
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return redactStringValue(value) as unknown as T;
  }

  if (typeof value === "bigint") {
    return value.toString() as unknown as T;
  }

  if (typeof value !== "object") {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString() as unknown as T;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactStringValue(value.message),
    } as unknown as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) =>
      redactSensitiveData(item, depth + 1),
    ) as unknown as T;
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(key)) {
      output[key] = REDACTED_VALUE;
    } else {
      output[key] = redactSensitiveData(entry, depth + 1);
    }
  }

  return output as T;
}
