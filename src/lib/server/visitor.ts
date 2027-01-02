import { isIP } from "node:net";

/**
 * Visitor address, IPv6 grouped by /64. The host documents no client-IP
 * header; its provider overwrites these, so the provider-specific one wins.
 * The shared proof-of-work budget in desk-session does not depend on them.
 */
export function visitorAddress(req: Request): string {
  for (const name of ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) {
    const raw = req.headers.get(name)?.split(",")[0]?.trim().toLowerCase() ?? "";
    const kind = isIP(raw);
    if (kind === 4) return raw;
    if (kind === 6) {
      const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(raw);
      if (mapped) return mapped[1];
      const [head, tail] = raw.split("::");
      const left = head ? head.split(":") : [];
      const right = tail ? tail.split(":") : [];
      const groups =
        tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
      return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":") + "::/64";
    }
  }
  return "unknown";
}
