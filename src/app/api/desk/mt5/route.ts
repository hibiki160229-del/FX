import { buildMt5Ea, mt5EaOrigin } from "@/lib/broker/mt5-ea";
import { isMt5BridgeHeartbeatFresh, loadMt5BridgeState } from "@/lib/broker/mt5-intents";
import { isMt5BridgeTokenConfigured, issueMt5BridgeToken, revokeMt5BridgeToken } from "@/lib/broker/mt5-token";
import { denyWithoutDeskAccess } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: Request) {
  const denied = await denyWithoutDeskAccess(req);
  if (denied) return denied;
  const state = await loadMt5BridgeState();
  return reply({
    ok: true,
    issued: await isMt5BridgeTokenConfigured(),
    connected: state.connected && isMt5BridgeHeartbeatFresh(state),
    lastHeartbeatMs: state.lastHeartbeatMs,
    loginMasked: state.mt5LoginMasked,
    server: state.mt5Server,
  });
}

/** Issues a new bridge file (replacing the old one), or revokes it. */
export async function POST(req: Request) {
  const denied = await denyWithoutDeskAccess(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { action?: unknown; origin?: unknown } | null;
  if (body?.action === "revoke") {
    await revokeMt5BridgeToken();
    return reply({ ok: true });
  }
  const origin = mt5EaOrigin(body?.origin);
  if (body?.action !== "issue" || !origin) return reply({ ok: false }, 400);
  return reply({ ok: true, source: buildMt5Ea(origin, await issueMt5BridgeToken()) });
}
