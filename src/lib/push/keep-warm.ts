/**
 * Closed-app host stay-awake.
 *
 * The signal watcher and analysis scheduler are in-process timers. They stop
 * when the host sleeps after the desk closes and keepalive traffic ends.
 * A local request every KEEP_WARM_MS keeps the Node process handling HTTP so
 * those timers can keep updating notices, push, settlement, and PnL.
 *
 * This cannot wake a host that is already asleep. The next boot still comes
 * from a user opening the app or from the scheduled keepalive wake.
 */

export const KEEP_WARM_MS = 20_000;

const g = globalThis as typeof globalThis & {
  __enmyakuKeepWarm?: {
    started: boolean;
    timer: ReturnType<typeof setInterval> | null;
  };
};

function state() {
  if (!g.__enmyakuKeepWarm) {
    g.__enmyakuKeepWarm = { started: false, timer: null };
  }
  return g.__enmyakuKeepWarm;
}

function healthUrl(): string {
  const port = process.env.PORT?.trim() || "3000";
  return `http://127.0.0.1:${port}/api/health`;
}

async function pingLocalHealth(): Promise<void> {
  const res = await fetch(healthUrl(), {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  // Drain the body so the socket can close. Status is intentionally ignored:
  // the request itself is the stay-awake signal.
  await res.arrayBuffer().catch(() => {});
}

export function startKeepWarm() {
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  const s = state();
  if (s.started) return;
  s.started = true;

  void pingLocalHealth().catch(() => {});
  s.timer = setInterval(() => {
    void pingLocalHealth().catch(() => {});
  }, KEEP_WARM_MS);
}
