import { demoKeyValid, syncDemo } from "@/lib/broker/mt5-demo";
import { runCronTick } from "@/lib/server/cron-tick";
import { takeAttempt } from "@/lib/server/rate-counter";
import { after } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const reply = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/** Demo EA sync: reports status and results, receives demo orders and exits. */
export async function POST(req: Request) {
  if (!(await demoKeyValid(req))) return reply("unauthorized", 401);
  if ((await takeAttempt("mt5-demo-sync", 30, 60_000)) == null) return reply("rate_limited", 429);
  if (Number(req.headers.get("content-length") ?? 0) > 20000) return reply("too_large", 413);
  const raw = await req.text();
  if (raw.length > 20000) return reply("too_large", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply("bad_request", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply("bad_request", 400);

  const out = await syncDemo(body as Record<string, unknown>);
  if (out.startsWith("enabled=1\n")) {
    // Keeps signals flowing while trading, under the same lease as external cron.
    try {
      after(async () => {
        const tick = await runCronTick("primary").catch(() => null);
        await tick?.background;
      });
    } catch {
      // Called outside a request scope (tests); the order is already claimed.
    }
  }
  return reply(out);
}
