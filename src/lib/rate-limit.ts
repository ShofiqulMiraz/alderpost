/**
 * Per-IP rate limiting.
 *
 * In-memory and therefore per-instance: a serverless deployment runs several
 * instances, so the effective ceiling is this limit times the instance count.
 * That is deliberate for a public demo — it stops a single browser tab hammering
 * the endpoint at zero infrastructure cost, and the real backstop against a
 * determined abuser is the hard spend cap set on the provider dashboard.
 *
 * A production build swaps this file for Upstash/Redis and gets exact limits
 * shared across instances.
 */

interface Window {
  count: number;
  resetAt: number;
}

const MINUTE = 60_000;

const LIMITS = {
  burst: { max: 6, windowMs: 2 * MINUTE },
  hourly: { max: 25, windowMs: 60 * MINUTE },
  daily: { max: 80, windowMs: 24 * 60 * MINUTE },
} as const;

type Bucket = keyof typeof LIMITS;

const buckets: Record<Bucket, Map<string, Window>> = {
  burst: new Map(),
  hourly: new Map(),
  daily: new Map(),
};

let lastSweep = Date.now();

/** Drop expired windows so the maps cannot grow without bound. */
function sweep(now: number) {
  if (now - lastSweep < 5 * MINUTE) return;
  lastSweep = now;

  for (const map of Object.values(buckets)) {
    for (const [key, window] of map) {
      if (window.resetAt <= now) map.delete(key);
    }
  }
}

export interface RateLimitResult {
  ok: boolean;
  /** Seconds until the offending window resets. Only set when `ok` is false. */
  retryAfter?: number;
}

export function checkRateLimit(ip: string): RateLimitResult {
  const now = Date.now();
  sweep(now);

  // Check every bucket before incrementing any, so a request that is going to
  // be rejected does not consume quota from the buckets that would have allowed it.
  for (const name of Object.keys(LIMITS) as Bucket[]) {
    const { max, windowMs } = LIMITS[name];
    const window = buckets[name].get(ip);

    if (window && window.resetAt > now && window.count >= max) {
      return { ok: false, retryAfter: Math.ceil((window.resetAt - now) / 1000) };
    }
    if (!window || window.resetAt <= now) {
      buckets[name].set(ip, { count: 0, resetAt: now + windowMs });
    }
  }

  for (const name of Object.keys(LIMITS) as Bucket[]) {
    buckets[name].get(ip)!.count += 1;
  }

  return { ok: true };
}

/**
 * Best-effort client IP. Vercel sets `x-forwarded-for`; the first entry is the
 * original client. Falls back to a shared key so a missing header degrades to
 * "everyone shares one bucket" rather than "nobody is limited".
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return headers.get("x-real-ip") ?? "unknown";
}
