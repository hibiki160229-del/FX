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

function clientIp(req: Request): string {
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
  const ip = clientIp(req);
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

