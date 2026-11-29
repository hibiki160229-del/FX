import { buildEntryAlerts } from "@/lib/alerts";
import { getAnalysisStore } from "@/lib/analysis/server-store";
import { fetchUsdJpyOhlcv } from "@/lib/data/fetch-ohlcv";
import {
  DESK_OHLCV_INTERVAL,
  DESK_OHLCV_RANGE,
} from "@/lib/realtime/config";
import { DEFAULT_RULE_SET, evaluateSignals } from "@/lib/signals";
import { sendPushToAll } from "./send";
import {
  canAnnounceServer,
  markAnnouncedServer,
  prependServerNotice,
} from "./server-notices";

/** Server-side signal poll — works even when no browser tab is open. */
export const SIGNAL_WATCH_MS = 60_000;

const g = globalThis as typeof globalThis & {
  __enmyakuSignalWatcher?: {
    started: boolean;
    timer: ReturnType<typeof setInterval> | null;
  };
};

function state() {
  if (!g.__enmyakuSignalWatcher) {
    g.__enmyakuSignalWatcher = { started: false, timer: null };
  }
  return g.__enmyakuSignalWatcher;
}

export async function tickSignalWatch(): Promise<{
  fired: number;
  pushed: number;
}> {
  const payload = await fetchUsdJpyOhlcv(
    DESK_OHLCV_RANGE,
    DESK_OHLCV_INTERVAL,
  );
  const bars = payload.bars;
  if (bars.length < 30) return { fired: 0, pushed: 0 };

  const ruleSet =
    getAnalysisStore().activeRuleSet ?? structuredClone(DEFAULT_RULE_SET);
  const hints = evaluateSignals(bars, ruleSet);
  const mark = bars[bars.length - 1]?.close ?? 0;
  const alerts = buildEntryAlerts(hints, bars, mark);

  let fired = 0;
  let pushed = 0;

  for (const alert of alerts) {
    const sideKey = `side:${alert.side}`;
    if (!canAnnounceServer(alert.id) || !canAnnounceServer(sideKey)) continue;
    markAnnouncedServer(alert.id);
    markAnnouncedServer(sideKey);

    prependServerNotice(alert);
    fired += 1;

    const result = await sendPushToAll({
      title: `円脈 — ${alert.labelJa}エントリー`,
      body: `入 ${alert.entryPrice.toFixed(3)} / 利確 ${alert.takeProfit.toFixed(3)} / 損切 ${alert.stopLoss.toFixed(3)}（${alert.rewardR}R）`,
      url: "/#notices",
      tag: alert.id,
    });
    pushed += result.sent;
  }

  return { fired, pushed };
}

export function startSignalWatcher() {
  const s = state();
  if (s.started) return;
  s.started = true;

  // First tick shortly after boot (avoid competing with analysis cold start)
  setTimeout(() => {
    void tickSignalWatch().catch(() => {});
  }, 8_000);

  s.timer = setInterval(() => {
    void tickSignalWatch().catch(() => {});
  }, SIGNAL_WATCH_MS);
}
