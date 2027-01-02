import { demoStatus, getDemoKey, revokeDemo, startDemo, stopDemo } from "@/lib/broker/mt5-demo";
import { buildDemoEa } from "@/lib/broker/mt5-demo-ea";
import { mt5EaOrigin } from "@/lib/broker/mt5-ea";
import { denyWithoutDeskAccess } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: Request) {
  const denied = await denyWithoutDeskAccess(req);
  if (denied) return denied;
  return reply(await demoStatus());
}

export async function POST(req: Request) {
  const denied = await denyWithoutDeskAccess(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { action?: unknown; origin?: unknown } | null;
  switch (body?.action) {
    case "download": {
      const origin = mt5EaOrigin(body.origin);
      if (!origin) return reply({ ok: false }, 400);
      return reply({ ok: true, source: buildDemoEa(origin, await getDemoKey()) });
    }
    case "start":
      return (await startDemo()) ? reply(await demoStatus()) : reply({ ok: false }, 409);
    case "stop":
      await stopDemo();
      return reply(await demoStatus());
    case "revoke":
      await revokeDemo();
      return reply(await demoStatus());
    default:
      return reply({ ok: false }, 400);
  }
}
