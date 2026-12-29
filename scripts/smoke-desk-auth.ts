/**
 * Smoke: desk APIs fail closed for strangers; admin token still works.
 * Identity path is covered by getIdentity + local DEV_VIEWER when
 * CURSOR_APP_ID is unset; this script forces fail-closed with CURSOR_APP_ID set.
 *
 * Usage:
 *   CURSOR_APP_ID=smoke-app ENMYAKU_KEEPALIVE_TOKEN=smoke-admin \
 *     npx tsx scripts/smoke-desk-auth.ts
 */
import assert from "node:assert/strict";
import { AUTO_TRADE_HARD_OFF, liveLotJpy } from "../src/lib/broker";
import {
  requireAdminToken,
  requireDeskAccess,
  requirePrivilegedAccess,
} from "../src/lib/server/auth";
import {
  DESK_SESSION_COOKIE,
  deskPasswordMatches,
  mintDeskSessionCookieValue,
} from "../src/lib/server/desk-session";

function req(headers?: Record<string, string>): Request {
  return new Request("http://enmyaku.local/api/signals/recent", {
    headers,
  });
}

async function main() {
  assert.equal(AUTO_TRADE_HARD_OFF, true);
  assert.equal(liveLotJpy(), 30_000);

  process.env.CURSOR_APP_ID = process.env.CURSOR_APP_ID || "smoke-app";
  process.env.ENMYAKU_KEEPALIVE_TOKEN =
    process.env.ENMYAKU_KEEPALIVE_TOKEN || "smoke-admin";

  const stranger = await requireDeskAccess(req());
  assert.equal(stranger.ok, false);

  const badAdmin = await requireDeskAccess(
    req({ "x-enmyaku-admin-token": "wrong-token" }),
  );
  assert.equal(badAdmin.ok, false);

  const keepalive = await requireDeskAccess(
    req({ "x-enmyaku-admin-token": process.env.ENMYAKU_KEEPALIVE_TOKEN! }),
  );
  assert.equal(keepalive.ok, true);
  assert.equal(keepalive.via, "admin_token");

  const privileged = await requirePrivilegedAccess(
    req({ "x-enmyaku-admin-token": process.env.ENMYAKU_KEEPALIVE_TOKEN! }),
  );
  assert.equal(privileged.ok, true);

  const privilegedStranger = await requirePrivilegedAccess(req());
  assert.equal(privilegedStranger.ok, false);

  const adminOnly = requireAdminToken(
    req({ authorization: `Bearer ${process.env.ENMYAKU_KEEPALIVE_TOKEN}` }),
  );
  assert.equal(adminOnly.ok, true);

  // Simulated Cursor identity must not open desk routes once CURSOR_APP_ID is set.
  const simulatedBlocked = await requireDeskAccess(req());
  assert.equal(simulatedBlocked.ok, false);

  process.env.DESK_PASSWORD = process.env.DESK_PASSWORD || "smoke-desk";
  assert.equal(deskPasswordMatches("wrong"), false);
  assert.equal(deskPasswordMatches(process.env.DESK_PASSWORD), true);

  const cookie = await mintDeskSessionCookieValue();
  const withCookie = await requireDeskAccess(
    req({ cookie: `${DESK_SESSION_COOKIE}=${cookie}` }),
  );
  assert.equal(withCookie.ok, true);
  assert.equal(withCookie.via, "desk_password");

  const forged = await requireDeskAccess(
    req({ cookie: `${DESK_SESSION_COOKIE}=1.abc.deadbeef` }),
  );
  assert.equal(forged.ok, false);

  console.log("smoke-desk-auth: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
