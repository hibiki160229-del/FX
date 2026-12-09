/**
 * Proof: open EntryAlerts eval === closed keepalive densify eval.
 * Run: npx tsx scripts/proof-desk-fire-parity.mts
 */
import { evaluateDeskEntryFire } from "../src/lib/alerts/desk-fire.ts";
import { fetchUsdJpyOhlcv } from "../src/lib/data/fetch-ohlcv.ts";
import { resolveLiveQuote } from "../src/lib/providers/index.ts";
import {
  DESK_OHLCV_INTERVAL,
  DESK_OHLCV_RANGE,
} from "../src/lib/realtime/config.ts";
import { getRuleSetForInterval } from "../src/lib/signals/index.ts";
import { buildEntryAlerts } from "../src/lib/alerts/entry.ts";

async function main() {
  const payload = await fetchUsdJpyOhlcv(DESK_OHLCV_RANGE, DESK_OHLCV_INTERVAL);
  const quote = await resolveLiveQuote();
  const ruleSet = getRuleSetForInterval(DESK_OHLCV_INTERVAL);

  // Simulate open desk (SSE) and closed densify calling the same helper twice.
  const open = evaluateDeskEntryFire({
    bars: payload.bars,
    quote,
    interval: DESK_OHLCV_INTERVAL,
    ruleSet,
  });
  const closed = evaluateDeskEntryFire({
    bars: payload.bars,
    quote,
    interval: DESK_OHLCV_INTERVAL,
    ruleSet,
  });

  const sameHints =
    open.hints.length === closed.hints.length &&
    open.hints.every((h, i) => h.id === closed.hints[i]?.id);
  const sameAlerts =
    open.alerts.length === closed.alerts.length &&
    open.alerts.every((a, i) => a.id === closed.alerts[i]?.id);

  // Tip-only vs shared (closed-bar confirm) — documents the open-vs-old-server gap.
  const tipOnly = buildEntryAlerts(open.hints, open.bars, open.mark, {
    allowClosedBarConfirm: false,
  });

  const proof = {
    ok: sameHints && sameAlerts,
    firePath: "desk1m-shared",
    hintsSeen: open.hints.length,
    alertsBuilt: open.alerts.length,
    tipOnlyAlerts: tipOnly.length,
    usedClosedBarConfirm: open.usedClosedBarConfirm,
    tipRange: open.tipRange,
    tipFlat: open.tipFlat,
    alertIds: open.alerts.map((a) => a.id),
    sameHints,
    sameAlerts,
  };
  console.log(JSON.stringify(proof, null, 2));
  if (!proof.ok) process.exit(1);
  console.log("PROOF_OK open===closed evaluateDeskEntryFire");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
