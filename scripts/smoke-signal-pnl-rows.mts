/**
 * Smoke: シグナル仮損益 row selection (remote fallback when local is frozen/empty).
 * Run: npx tsx scripts/smoke-signal-pnl-rows.mts
 */
import { selectSignalPnlLiveRows } from "../src/lib/pnl/signal-pnl-rows.ts";
import type { SignalNotice } from "../src/lib/notices/types.ts";
import type { FloatingSignalRow } from "../src/lib/push/floating-pnl-store.ts";

function notice(
  partial: Partial<SignalNotice> & Pick<SignalNotice, "id" | "side">,
): SignalNotice {
  return {
    labelJa: partial.side === "long" ? "買い" : "売り",
    title: partial.title ?? `n-${partial.id}`,
    entryPrice: partial.entryPrice ?? 160,
    takeProfit: partial.takeProfit ?? 161,
    stopLoss: partial.stopLoss ?? 159,
    rewardR: 1,
    strength: 1,
    reasons: [],
    at: 0,
    receivedAt: partial.receivedAt ?? 1,
    read: false,
    ...partial,
  };
}

const remote: FloatingSignalRow[] = [
  {
    key: "sig:remote",
    noticeId: "remote",
    side: "long",
    labelJa: "買い",
    title: "server-open",
    when: 99,
    entryPrice: 160,
    takeProfit: 162,
    stopLoss: 158,
    pnl: 1000,
    move: 0.1,
    valuedAt: 160.1,
  },
];

// Local feed empty + usable mark → use remote open rows.
{
  const r = selectSignalPnlLiveRows({
    markOk: true,
    mark: 160.2,
    notices: [],
    remoteSignals: remote,
  });
  if (!r.usedRemote || r.liveRows.length !== 1) {
    throw new Error(`empty local should use remote, got ${JSON.stringify(r)}`);
  }
}

// All local notices frozen at mark → still fall back to remote (old bug gated this).
{
  const frozenNotice = notice({
    id: "frozen",
    side: "long",
    entryPrice: 160,
    takeProfit: 160.05,
    stopLoss: 159,
    receivedAt: 1,
  });
  // Mark inside TP band → frozen.
  const r = selectSignalPnlLiveRows({
    markOk: true,
    mark: 160.05,
    notices: [frozenNotice],
    remoteSignals: remote,
  });
  if (!r.usedRemote || r.liveRows[0]?.title !== "server-open") {
    throw new Error(
      `frozen local must fall back to remote, got ${JSON.stringify(r)}`,
    );
  }
  if (r.frozenCount < 1) {
    throw new Error(`expected frozenCount>=1, got ${r.frozenCount}`);
  }
}

// Open local notice wins on overlap; remote-only rows still union in.
{
  const open = notice({
    id: "open",
    side: "long",
    entryPrice: 160,
    takeProfit: 165,
    stopLoss: 155,
    receivedAt: 50,
  });
  const r = selectSignalPnlLiveRows({
    markOk: true,
    mark: 160.2,
    notices: [open],
    remoteSignals: remote,
  });
  if (r.usedRemote) {
    throw new Error(`mixed local+remote should not be usedRemote-only`);
  }
  if (!r.liveRows.some((row) => row.title === "n-open")) {
    throw new Error(`open local should remain, got ${JSON.stringify(r)}`);
  }
  if (!r.liveRows.some((row) => row.title === "server-open")) {
    throw new Error(
      `remote-only row must union in (anti-shrink), got ${JSON.stringify(r)}`,
    );
  }
  if (r.liveRows.length !== 2) {
    throw new Error(`expected 2 union rows, got ${r.liveRows.length}`);
  }
}

// First-N freeze trap: older frozen + newer open beyond old slice(0,12) still shows.
{
  const frozenMany = Array.from({ length: 12 }, (_, i) =>
    notice({
      id: `f${i}`,
      side: "long",
      entryPrice: 160,
      takeProfit: 160.01,
      stopLoss: 159,
      receivedAt: 100 - i,
    }),
  );
  const openTail = notice({
    id: "tail-open",
    side: "short",
    entryPrice: 160,
    takeProfit: 150,
    stopLoss: 170,
    receivedAt: 1,
    title: "tail-open",
  });
  const r = selectSignalPnlLiveRows({
    markOk: true,
    mark: 160.01,
    notices: [...frozenMany, openTail],
    remoteSignals: [],
  });
  if (r.usedRemote || !r.liveRows.some((row) => row.title === "tail-open")) {
    throw new Error(`must find open beyond frozen head, got ${JSON.stringify(r)}`);
  }
}

console.log("SMOKE_OK signal-pnl-rows");
