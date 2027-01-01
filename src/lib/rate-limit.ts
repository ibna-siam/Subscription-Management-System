import { RateLimitError } from "./errors";

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 5_000;

export function assertRateLimit(options: {
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): void {
  const now = options.nowMs ?? Date.now();
  const windowStart = now - options.windowMs;

  if (buckets.size > MAX_TRACKED_KEYS) {
    for (const [k, bucket] of buckets.entries()) {
      if (bucket.timestamps.every((t) => t <= windowStart)) {
        buckets.delete(k);
      }
    }
  }

  const existing = buckets.get(options.key);
  const recent = existing
    ? existing.timestamps.filter((t) => t > windowStart)
    : [];

  if (recent.length >= options.limit) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + options.windowMs - now) / 1000),
    );
    throw new RateLimitError(retryAfterSeconds);
  }

  recent.push(now);
  buckets.set(options.key, { timestamps: recent });
}

export function resetRateLimiters(): void {
  buckets.clear();
}
