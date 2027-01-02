import { cronTokenValid, runCronTick } from "@/lib/server/cron-tick";
import { after } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** External cron entry. `?src=backup` runs only when the primary is late. */
async function handle(req: Request) {
  try {
    if (!(await cronTokenValid(req))) return reply({ ok: false, error: "unauthorized" }, 401);
    const backup = new URL(req.url).searchParams.get("src") === "backup";
    const { status, body, background } = await runCronTick(backup ? "backup" : "primary");
    if (background) after(() => background);
    return reply(body, status);
  } catch {
    return reply({ ok: false, error: "unavailable" }, 503);
  }
}

export const GET = handle;
export const POST = handle;
