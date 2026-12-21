/**
 * Closed-app host stay-awake.
 *
 * The signal watcher and analysis scheduler are in-process timers. They stop
 * when the host sleeps after the desk closes and keepalive traffic ends.
 * A local request keeps the Node process handling HTTP so those timers can
 * keep updating notices, push, settlement, and PnL.
 *
 * Localhost never crosses the private apps gate. If the host freezes the
 * process, this loop freezes with it and cannot wake the app again. The next
 * boot still comes from a signed-in open or from the scheduled keepalive.
 */

import { startSignalWatcher } from "./signal-watcher";

export const KEEP_WARM_MS = 20_000;

const g = globalThis as typeof globalThis & {
  __enmyakuKeepWarm?: {
    started: boolean;
    timer: ReturnType<typeof setInterval> | null;
    port: string | null;
  };
};

function state() {
  if (!g.__enmyakuKeepWarm) {
    g.__enmyakuKeepWarm = { started: false, timer: null, port: null };
  }
  return g.__enmyakuKeepWarm;
}

function candidatePorts(): string[] {
  const ports = [state().port, process.env.PORT?.trim(), "3000", "8080"];
  return [...new Set(ports.filter((port): port is string => Boolean(port)))];
}

async function pingPort(port: string): Promise<boolean> {
  const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  const text = await res.text().catch(() => "");
  return res.ok && text.includes('"ok":true');
}

async function pingLocalHealth(): Promise<void> {
  startSignalWatcher();
  for (const port of candidatePorts()) {
    try {
      if (await pingPort(port)) {
        state().port = port;
        return;
      }
    } catch {
      // Try the next listen port. Hosted PORT is not always 3000.
    }
  }
}

export function startKeepWarm() {
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  const s = state();
  if (s.started && s.timer) return;
  if (s.timer) clearInterval(s.timer);
  s.started = true;

  void pingLocalHealth().catch(() => {});
  s.timer = setInterval(() => {
    void pingLocalHealth().catch(() => {});
  }, KEEP_WARM_MS);
}
