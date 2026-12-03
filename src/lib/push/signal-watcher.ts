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
import { saveWatchStatus } from "./watch-status";

/** Server-side signal poll — works even when no browser tab is open. */
export const SIGNAL_WATCH_MS = 60_000;

/**
 * Denser open MTM / TP-SL tick — floating シグナル仮損益 + 建玉含み損益
 * refresh without waiting for the full signal scan.
 */
export const FLOATING_PNL_WATCH_MS = 15_000;

const g = globalThis as typeof globalThis & {
  __enmyakuSignalWatcher?: {
    started: boolean;
    timer: ReturnType<typeof setInterval> | null;
    mtmTimer: ReturnType<typeof setInterval> | null;
  };
};

function state() {
  if (!g.__enmyakuSignalWatcher) {
    g.__enmyakuSignalWatcher = {
      started: false,
      timer: null,
      mtmTimer: null,
    };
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
  floatingSignals: number;
  floatingPositions: number;
  mark: number | null;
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

        // Entry moment with app closed: durable notice + paper fill + push.
        await prependServerNotice(alert);
        fired += 1;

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

  // Always manage open paper (TP/SL + floating/fixed PnL) even on quiet ticks.
  const managed = await tickPaperManagement();

  const result = {
    fired,
    pushed,
    paperOpened,
    paperClosed: managed.closed.length,
    fixedUpserted: managed.fixedUpserted,
    floatingSignals: managed.floating?.signals.length ?? 0,
    floatingPositions: managed.floating?.positions.length ?? 0,
    mark: managed.mark,
    intervals: series.map((s) => s.interval),
  };

  // Durable heartbeat so desk/phone can see closed-PC updates are alive.
  await saveWatchStatus({
    fired: result.fired,
    fixedUpserted: result.fixedUpserted,
    paperOpened: result.paperOpened,
    paperClosed: result.paperClosed,
    mark: result.mark,
  }).catch(() => {});

  return result;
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

  // Denser MTM so シグナル仮損益 keeps moving while the desk is closed.
  setTimeout(() => {
    void tickPaperManagement().catch(() => {});
  }, 12_000);
  s.mtmTimer = setInterval(() => {
    void tickPaperManagement().catch(() => {});
  }, FLOATING_PNL_WATCH_MS);
}
