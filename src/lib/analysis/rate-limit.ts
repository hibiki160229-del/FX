/**
 * In-process sliding-window rate limiter (per key).
 * Soft defense against resource exhaustion on analyze/ohlcv.
 */

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
};

export function takeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { hits: [] };
    buckets.set(key, bucket);
  }
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= limit) {
    const oldest = bucket.hits[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(0, windowMs - (now - oldest)),
    };
  }
  bucket.hits.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, limit - bucket.hits.length),
    retryAfterMs: 0,
  };
}

/**
 * Prefer Cursor private/team app viewer `sub` when the gate injects
 * x-cursor-identity(-v2). Falls back to client IP. Unverified decode is
 * enough for soft rate-limit bucketing (platform strips client forgeries).
 */
function viewerSubFromRequest(req: Request): string | null {
  const raw =
    req.headers.get("x-cursor-identity-v2") ??
    req.headers.get("x-cursor-identity");
  if (!raw) return null;
  try {
    const token = raw.startsWith("Bearer ") ? raw.slice(7).trim() : raw.trim();
    const payload = token.split(".")[1];
    if (!payload) return null;
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? b64 : b64 + "=".repeat(4 - (b64.length % 4));
    const json = JSON.parse(
      Buffer.from(pad, "base64").toString("utf8"),
    ) as { sub?: unknown };
    return typeof json.sub === "string" && json.sub.length > 0 ? json.sub : null;
  } catch {
    return null;
  }
}

function clientIpFromRequest(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  if (xf) {
    const first = xf.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  return "anon";
}

export function clientKeyFromRequest(req: Request): string {
  const sub = viewerSubFromRequest(req);
  if (sub) return `viewer:${sub}`;
  return clientIpFromRequest(req);
}
