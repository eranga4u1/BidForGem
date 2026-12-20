/**
 * A tiny in-process sliding-window rate limiter. Reusable and framework-thin:
 * the auth service consults it, and the HTTP layer can key it by IP and email.
 * Production would back this with Redis (mirrors the Socket.IO adapter plan);
 * the interface stays the same.
 */
export interface RateLimiter {
  /** Record a hit for `key`. Returns true if allowed, false if over the limit. */
  hit(key: string, limit: number, windowMs: number): boolean;
  /** Forget all hits for `key` (e.g. after a successful login). Optional. */
  reset?(key: string): void;
}

export function createInMemoryRateLimiter(now: () => number = Date.now): RateLimiter {
  const sweepIntervalMs = 60_000;
  const buckets = new Map<string, { timestamps: number[]; expiresAt: number }>();
  let nextSweepAt = 0;

  return {
    hit(key, limit, windowMs) {
      const current = now();
      if (current >= nextSweepAt) {
        for (const [bucketKey, bucket] of buckets) {
          if (bucket.expiresAt <= current) buckets.delete(bucketKey);
        }
        nextSweepAt = current + sweepIntervalMs;
      }
      const cutoff = current - windowMs;
      const recent = (buckets.get(key)?.timestamps ?? []).filter((ts) => ts > cutoff);
      if (recent.length >= limit) {
        return false;
      }
      recent.push(current);
      buckets.set(key, { timestamps: recent, expiresAt: current + windowMs });
      return true;
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}
