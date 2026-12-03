type ConnState = {
  count: number;
  touchedAt: number;
};

const g = globalThis as typeof globalThis & {
  __enmyakuSseConnByIp?: Map<string, ConnState>;
};

function store(): Map<string, ConnState> {
  if (!g.__enmyakuSseConnByIp) {
    g.__enmyakuSseConnByIp = new Map();
  }
  return g.__enmyakuSseConnByIp;
}

/**
 * Bucket SSE connections by Cursor viewer when present (phone+PC share one
 * budget), else by IP. Matches clientKeyFromRequest so private-app use is
 * predictable behind the apps gate.
 */
function clientKey(req: Request): string {
  const raw =
    req.headers.get("x-cursor-identity-v2") ??
    req.headers.get("x-cursor-identity");
  if (raw) {
    try {
      const token = raw.startsWith("Bearer ") ? raw.slice(7).trim() : raw.trim();
      const payload = token.split(".")[1];
      if (payload) {
        const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
        const pad =
          b64.length % 4 === 0 ? b64 : b64 + "=".repeat(4 - (b64.length % 4));
        const json = JSON.parse(
          Buffer.from(pad, "base64").toString("utf8"),
        ) as { sub?: unknown };
        if (typeof json.sub === "string" && json.sub.length > 0) {
          return `viewer:${json.sub}`;
        }
      }
    } catch {
      // fall through to IP
    }
  }
  const xf = req.headers.get("x-forwarded-for");
  if (xf) {
    const first = xf.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  return "anon";
}

export function beginSseConnection(req: Request, maxPerIp: number): {
  ok: boolean;
  ip: string;
} {
  const ip = clientKey(req);
  const now = Date.now();
  const s = store();

  for (const [k, v] of s.entries()) {
    if (now - v.touchedAt > 10 * 60_000 || v.count <= 0) s.delete(k);
  }

  const st = s.get(ip) ?? { count: 0, touchedAt: now };
  if (st.count >= maxPerIp) return { ok: false, ip };
  st.count += 1;
  st.touchedAt = now;
  s.set(ip, st);
  return { ok: true, ip };
}

export function endSseConnection(ip: string) {
  const s = store();
  const st = s.get(ip);
  if (!st) return;
  st.count = Math.max(0, st.count - 1);
  st.touchedAt = Date.now();
  if (st.count === 0) s.delete(ip);
  else s.set(ip, st);
}

