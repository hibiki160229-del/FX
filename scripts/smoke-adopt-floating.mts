/**
 * Smoke: floating PnL adopt must not flicker richer open rows away.
 * Run: npx tsx scripts/smoke-adopt-floating.mts
 */
import {
  adoptFloatingPnlState,
  adoptServerMarkShell,
} from "../src/lib/pnl/adopt-floating.ts";
import type { FloatingPnlState } from "../src/lib/push/floating-pnl-store.ts";

const rich: FloatingPnlState = {
  mark: 160.1,
  updatedAt: 1_000,
  signals: [
    {
      key: "sig:a",
      noticeId: "a",
      side: "long",
      labelJa: "買い",
      title: "open",
      when: 1,
      entryPrice: 160,
      takeProfit: 161,
      stopLoss: 159,
      pnl: 1000,
      move: 0.1,
      valuedAt: 160.1,
    },
  ],
  positions: [],
};

const emptyMark: FloatingPnlState = {
  mark: 160.2,
  updatedAt: 2_000,
  signals: [],
  positions: [],
};

{
  const next = adoptFloatingPnlState(rich, emptyMark);
  if (!next || next.signals.length !== 1) {
    throw new Error("empty incoming must keep prior open rows");
  }
  if (next.mark !== 160.2) {
    throw new Error("newer empty snapshot should still refresh mark");
  }
}

{
  const withRows: FloatingPnlState = {
    ...emptyMark,
    signals: [
      {
        ...rich.signals[0],
        key: "sig:b",
        noticeId: "b",
        title: "server-open",
        pnl: 2000,
      },
    ],
  };
  const next = adoptFloatingPnlState(rich, withRows);
  if (!next || next.signals.length !== 1 || next.signals[0].key !== "sig:b") {
    throw new Error("non-empty incoming should replace");
  }
}

{
  const next = adoptServerMarkShell(rich, 160.3, 3_000);
  if (next.signals.length !== 1 || next.mark !== 160.3) {
    throw new Error("mark shell must preserve signals");
  }
}

{
  const next = adoptFloatingPnlState(null, emptyMark);
  if (!next || next.signals.length !== 0) {
    throw new Error("null prev may adopt empty");
  }
}

console.log("SMOKE_OK adopt-floating");
