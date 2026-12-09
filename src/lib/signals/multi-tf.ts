import { fetchUsdJpyOhlcv } from "@/lib/data/fetch-ohlcv";
import { SIGNAL_WATCH_TFS } from "@/lib/realtime/config";
import type { OhlcvBar, SignalHint } from "@/lib/types";
import { getRuleSetForInterval } from "./definitions";
import { evaluateSignals } from "./rules";

export type MultiTfBars = {
  interval: string;
  range: string;
  bars: OhlcvBar[];
  source: string;
};

/** Fetch OHLCV for each signal-watch TF (1m desk + 5m / 15m / 30m / 1h). */
export async function fetchSignalWatchBars(): Promise<MultiTfBars[]> {
  const settled = await Promise.allSettled(
    SIGNAL_WATCH_TFS.map(async (tf) => {
      const payload = await fetchUsdJpyOhlcv(tf.range, tf.interval);
      return {
        interval: tf.interval,
        range: tf.range,
        bars: payload.bars,
        source: payload.source,
      } satisfies MultiTfBars;
    }),
  );
  const out: MultiTfBars[] = [];
  for (const s of settled) {
    if (s.status === "fulfilled" && s.value.bars.length >= 40) {
      out.push(s.value);
    }
  }
  return out;
}

/**
 * Evaluate each TF with its RULE_SETS_BY_INTERVAL pack (desk core + HOLD extras).
 * H1 pack is DEFAULT_RULE_SET; short TFs keep floors-passed desk/HOLD wiring.
 */
export function evaluateMultiTfSignals(
  series: MultiTfBars[],
): SignalHint[] {
  const hints: SignalHint[] = [];
  for (const s of series) {
    const ruleSet = getRuleSetForInterval(s.interval);
    hints.push(
      ...evaluateSignals(s.bars, ruleSet, { interval: s.interval }),
    );
  }
  return hints.sort((a, b) => b.strength - a.strength);
}

/** Fetch + evaluate in one step (server watcher / desk poll). */
export async function collectMultiTfHints(): Promise<{
  series: MultiTfBars[];
  hints: SignalHint[];
}> {
  const series = await fetchSignalWatchBars();
  return { series, hints: evaluateMultiTfSignals(series) };
}
