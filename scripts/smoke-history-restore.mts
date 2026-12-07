/**
 * Smoke: history restore / wipe-guard for notices + fixed PnL + paper.
 * Run: env -u DATABASE_URL npx tsx scripts/smoke-history-restore.mts
 */
import { createInitialPaperState, paperBookSize } from "../src/lib/paper/broker.ts";
import { putServerPaper, saveServerPaper } from "../src/lib/paper/server-store.ts";
import {
  mergeFixedPnlRows,
  type FixedPnlLocalRow,
} from "../src/lib/pnl/fixed-storage.ts";
import { upsertFixedPnlSnapshots } from "../src/lib/push/fixed-pnl-store.ts";
import {
  listServerNotices,
  upsertServerNotices,
} from "../src/lib/push/server-notices.ts";
import { saveWatchStatus, loadWatchStatus } from "../src/lib/push/watch-status.ts";

const now = Date.now();
const notice = {
  id: "smoke-hist-notice-1",
  side: "long" as const,
  labelJa: "買い" as const,
  title: "履歴レストアスモーク",
  entryPrice: 150,
  takeProfit: 150.5,
  stopLoss: 149.8,
  rewardR: 2,
  strength: 0.7,
  reasons: ["smoke"],
  at: Math.floor(now / 1000),
  receivedAt: now - 3 * 60 * 60 * 1000,
};

await upsertServerNotices([notice]);
const notices = await listServerNotices();
if (!notices.some((n) => n.id === notice.id)) {
  throw new Error("expected notice upsert");
}

const localFixed: FixedPnlLocalRow[] = [
  {
    key: "sig:smoke-hist-notice-1",
    title: notice.title,
    when: notice.receivedAt,
    zone: "tp",
    pnl: 12_000,
    kind: "signal",
    side: "long",
    valuedAt: 150.5,
  },
];
const remoteEmpty: FixedPnlLocalRow[] = [];
const merged = mergeFixedPnlRows(localFixed, remoteEmpty);
if (merged.length !== 1) throw new Error("merge must keep local when remote empty");
// Accidental empty remote still restores; intentional wipe uses wipeEpoch (see smoke-fixed-pnl-overview).

await upsertFixedPnlSnapshots([
  {
    ...localFixed[0],
    side: "long",
    valuedAt: 150.5,
    updatedAt: now,
  },
]);

const rich = {
  ...createInitialPaperState(),
  updatedAt: now - 60_000,
  history: [
    {
      id: "tr_smoke_1",
      side: "buy" as const,
      lots: 1,
      price: 150,
      pnl: 5000,
      at: now - 60_000,
      note: "smoke history",
    },
  ],
};
await saveServerPaper(rich);

const emptyShell = {
  ...createInitialPaperState(),
  updatedAt: Date.now(), // newer empty must not wipe
};
const rejected = await putServerPaper(emptyShell);
if (rejected.accepted) throw new Error("empty shell must not wipe rich paper");
if (paperBookSize(rejected.paper) < 1) {
  throw new Error("rich paper history must remain");
}

await saveWatchStatus({ fired: 1, fixedUpserted: 1, mark: 150.25 });
const watch = await loadWatchStatus();
if (!watch || watch.lastTickAt <= 0) throw new Error("watch status missing");

console.log("SMOKE_OK", {
  notices: notices.length,
  mergedFixed: merged.length,
  paperHistory: rejected.paper.history.length,
  watcherAt: watch.lastTickAt,
});
