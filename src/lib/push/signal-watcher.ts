import { buildEntryAlerts } from "@/lib/alerts";
import {
  autoEnterFromAlert,
  tickPaperManagement,
} from "@/lib/paper/auto-entry";
import { isUsableMark } from "@/lib/paper/zones";
import {
  collectMultiTfHints,
  type MultiTfBars,
} from "@/lib/signals";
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

function barsForHint(
  series: MultiTfBars[],
  interval: string | undefined,
): MultiTfBars | undefined {
  if (!interval) return series[0];
  return series.find((s) => s.interval === interval) ?? series[0];
}

export async function tickSignalWatch(): Promise<{
  fired: number;
  pushed: number;
  paperOpened: number;
  paperClosed: number;
  fixedUpserted: number;
  intervals: string[];
}> {
  const { series, hints } = await collectMultiTfHints();
  let fired = 0;
  let pushed = 0;
  let paperOpened = 0;

  if (series.length > 0 && hints.length > 0) {
    // Build entry alerts per TF so chart-confirm uses that TF's bars.
    const byInterval = new Map<string, typeof hints>();
    for (const h of hints) {
      const key = h.interval ?? "unknown";
      const list = byInterval.get(key) ?? [];
      list.push(h);
      byInterval.set(key, list);
    }

    for (const [interval, tfHints] of byInterval) {
      const pack = barsForHint(series, interval);
      if (!pack || pack.bars.length < 30) continue;
      const mark = pack.bars[pack.bars.length - 1]?.close ?? 0;
      const alerts = buildEntryAlerts(tfHints, pack.bars, mark);

      for (const alert of alerts) {
        const sideKey = `side:${interval}:${alert.side}`;
        const alertKey = `${interval}:${alert.id}`;
        if (!canAnnounceServer(alertKey) || !canAnnounceServer(sideKey)) continue;
        markAnnouncedServer(alertKey);
        markAnnouncedServer(sideKey);

        await prependServerNotice(alert);
        fired += 1;

        // Durable virtual fill — does not require an open browser tab.
        const fill = await autoEnterFromAlert(alert, {
          price: isUsableMark(mark) ? mark : alert.entryPrice,
        });
        if (fill.opened) paperOpened += 1;

        const result = await sendPushToAll({
          title: `マネーゲーム — ${alert.labelJa}エントリー（${interval}）`,
          body: `入 ${alert.entryPrice.toFixed(3)} / 利確 ${alert.takeProfit.toFixed(3)} / 損切 ${alert.stopLoss.toFixed(3)}（${alert.rewardR}R）`,
          url: "/#notices",
          tag: alertKey,
        });
        pushed += result.sent;
      }
    }
  }

  // Always manage open paper (TP/SL + 固定仮損益) even on quiet signal ticks.
  const managed = await tickPaperManagement();

  return {
    fired,
    pushed,
    paperOpened,
    paperClosed: managed.closed.length,
    fixedUpserted: managed.fixedUpserted,
    intervals: series.map((s) => s.interval),
  };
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
