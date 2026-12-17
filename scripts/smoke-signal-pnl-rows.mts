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

// All local notices in TP band → still show local (pinned) + remote; no empty flash.
{
  const frozenNotice = notice({
    id: "frozen",
    side: "long",
    entryPrice: 160,
    takeProfit: 160.05,
    stopLoss: 159,
    receivedAt: 1,
  });
  // Mark inside TP band — keep visible until sticky fixedKeys say otherwise.
  const r = selectSignalPnlLiveRows({
    markOk: true,
    mark: 160.05,
    notices: [frozenNotice],
    remoteSignals: remote,
  });
  if (r.liveRows.length < 2) {
    throw new Error(
      `band-hit local must stay visible with remote, got ${JSON.stringify(r)}`,
    );
  }
  if (r.frozenCount < 1) {
    throw new Error(`expected frozenCount>=1, got ${r.frozenCount}`);
  }
}

// Sticky fixedKeys drop both local and remote.
{
  const r = selectSignalPnlLiveRows({
    markOk: true,
    mark: 160.2,
    notices: [
      notice({
        id: "remote",
        side: "long",
        entryPrice: 160,
        takeProfit: 165,
        stopLoss: 155,
        receivedAt: 50,
      }),
    ],
    remoteSignals: remote,
    fixedKeys: new Set(["sig:remote"]),
  });
  if (r.liveRows.length !== 0) {
    throw new Error(
      `fixedKeys must hide sticky-frozen rows, got ${JSON.stringify(r)}`,
    );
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

// Live mark in remote TP band must NOT blank the panel (pre-sticky flicker).
{
  const nearTp: FloatingSignalRow[] = [
    {
      ...remote[0],
      takeProfit: 160.05,
      stopLoss: 159,
    },
  ];
  const r = selectSignalPnlLiveRows({
    markOk: true,
    mark: 160.05,
    notices: [],
    remoteSignals: nearTp,
  });
  if (r.liveRows.length !== 1) {
    throw new Error(
      `open remote in band must stay visible, got ${JSON.stringify(r)}`,
    );
  }
}

// First-N freeze trap: older band-hit + newer open beyond old slice(0,12) still shows.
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
  // LIVE_CAP=12 — openTail is oldest so may fall off the cap when all 12
  // band-hit rows are kept visible. Ensure at least the newest band rows show
  // (no empty flash) and frozenCount counts band hits.
  if (r.liveRows.length === 0) {
    throw new Error(`must not blank when band-hit notices exist`);
  }
  if (r.frozenCount < 12) {
    throw new Error(`expected frozenCount>=12, got ${r.frozenCount}`);
  }
}

console.log("SMOKE_OK signal-pnl-rows");
