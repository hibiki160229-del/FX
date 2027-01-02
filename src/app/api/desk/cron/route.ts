import { requireDeskAccess } from "@/lib/server/auth";
import { getCronToken, readCronStatus, rotateCronToken } from "@/lib/server/cron-tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function owner(req: Request) {
  const auth = await requireDeskAccess(req);
  return auth.ok && (auth.via === "desk_password" || auth.via === "identity");
}

export async function GET(req: Request) {
  if (!(await owner(req))) return reply({ ok: false }, 401);
  return reply({ ok: true, ...(await readCronStatus()) });
}

/** Shows or replaces the tick-only token for the signed-in owner. */
export async function POST(req: Request) {
  if (!(await owner(req))) return reply({ ok: false }, 401);
  const body = (await req.json().catch(() => ({}))) as { rotate?: unknown } | null;
  const token = body?.rotate === true ? await rotateCronToken() : await getCronToken();
  return reply({ ok: true, token });
}
