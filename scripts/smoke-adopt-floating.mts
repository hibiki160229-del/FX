/**
 * Smoke: floating PnL adopt must not flicker / shrink richer open rows.
 * Run: npx tsx scripts/smoke-adopt-floating.mts
 */
import {
  adoptFloatingPnlState,
  adoptServerMarkShell,
} from "../src/lib/pnl/adopt-floating.ts";
import type { FloatingPnlState } from "../src/lib/push/floating-pnl-store.ts";

function row(
  key: string,
  noticeId: string,
  title: string,
  pnl: number,
): FloatingPnlState["signals"][number] {
  return {
    key,
    noticeId,
    side: "long",
    labelJa: "買い",
    title,
    when: noticeId.charCodeAt(0),
    entryPrice: 160,
    takeProfit: 161,
    stopLoss: 159,
    pnl,
    move: 0.1,
    valuedAt: 160.1,
  };
}

const rich: FloatingPnlState = {
  mark: 160.1,
  updatedAt: 1_000,
  signals: [row("sig:a", "a", "open-a", 1000), row("sig:c", "c", "open-c", 3000)],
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
  if (!next || next.signals.length !== 2) {
    throw new Error("empty incoming must keep prior open rows");
  }
  if (next.mark !== 160.2) {
    throw new Error("newer empty snapshot should still refresh mark");
  }
}

{
  // Thinner non-empty server payload — the post-#94 shrink bug.
  const thinner: FloatingPnlState = {
    mark: 160.25,
    updatedAt: 2_500,
    signals: [row("sig:a", "a", "open-a-refreshed", 1100)],
    positions: [],
  };
  const next = adoptFloatingPnlState(rich, thinner);
  if (!next || next.signals.length !== 2) {
    throw new Error(
      `thinner incoming must union-keep prior rows, got ${next?.signals.length}`,
    );
  }
  const a = next.signals.find((s) => s.key === "sig:a");
  const c = next.signals.find((s) => s.key === "sig:c");
  if (!a || a.pnl !== 1100 || a.title !== "open-a-refreshed") {
    throw new Error("overlapping key should refresh from incoming");
  }
  if (!c || c.pnl !== 3000) {
    throw new Error("prev-only key must survive thinner adopt");
  }
  if (next.mark !== 160.25) {
    throw new Error("thinner newer snapshot should refresh mark");
  }
}

{
  const withNew: FloatingPnlState = {
    ...emptyMark,
    signals: [row("sig:b", "b", "server-open", 2000)],
  };
  const next = adoptFloatingPnlState(rich, withNew);
  if (!next || next.signals.length !== 3) {
    throw new Error("non-empty incoming should union with prior");
  }
  if (!next.signals.some((s) => s.key === "sig:b")) {
    throw new Error("incoming-only key must appear");
  }
}

{
  const next = adoptServerMarkShell(rich, 160.3, 3_000);
  if (next.signals.length !== 2 || next.mark !== 160.3) {
    throw new Error("mark shell must preserve signals");
  }
}

{
  const next = adoptFloatingPnlState(null, emptyMark);
  if (!next || next.signals.length !== 0) {
    throw new Error("null prev may adopt empty");
  }
}

{
  // Sticky freeze prune — anti-shrink must not resurrect fixed rows.
  const next = adoptFloatingPnlState(rich, emptyMark, {
    fixedKeys: new Set(["sig:a"]),
  });
  if (!next || next.signals.length !== 1 || next.signals[0]?.key !== "sig:c") {
    throw new Error(
      `fixedKeys must prune sig:a from union, got ${JSON.stringify(next?.signals)}`,
    );
  }
}

{
  const next = adoptServerMarkShell(rich, 160.4, 4_000, {
    fixedKeys: new Set(["sig:c"]),
  });
  if (next.signals.length !== 1 || next.signals[0]?.key !== "sig:a") {
    throw new Error("mark shell must honor fixedKeys prune");
  }
}

console.log("SMOKE_OK adopt-floating");
