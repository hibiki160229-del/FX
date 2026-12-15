import { DEFAULT_RULE_SET, type SignalRuleSet } from "@/lib/signals";
import {
  loadDurableActiveRuleSet,
  saveDurableActiveRuleSet,
} from "./durable-rules";
import { mergeAutoPromote } from "./promote";
import type { AnalysisRunResult } from "./types";

export type LoopRunState = "idle" | "running" | "ok" | "error";

export type AnalysisLoopSnapshot = {
  state: LoopRunState;
  /** Epoch ms of last completed attempt (ok or error). */
  lastRunAt: number | null;
  /** Epoch ms when the current/next scheduled run is due. */
  nextRunAt: number | null;
  lastError: string | null;
  /** Whether winners were auto-written into activeRuleSet on last ok run. */
  autoPromoted: boolean;
  promotedCount: number;
  barCount: number | null;
  source: "twelve_data" | "yahoo" | "oanda" | "sample" | null;
  interval: string | null;
  passedCount: number;
  candidateCount: number;
  activeRuleSet: SignalRuleSet;
  /** Slim ranked list for UI (top N). */
  rankedTop: AnalysisRunResult["ranked"];
  extractionNoteJa: string | null;
  asOf: number | null;
};

type Store = {
  state: LoopRunState;
  lastRunAt: number | null;
  nextRunAt: number | null;
  lastError: string | null;
  autoPromoted: boolean;
  promotedCount: number;
  lastResult: AnalysisRunResult | null;
  activeRuleSet: SignalRuleSet;
  runningSince: number | null;
  /** Bumped on every in-memory write so hydrate cannot clobber a newer adopt. */
  rulesEpoch: number;
};

const g = globalThis as typeof globalThis & {
  __enmyakuAnalysisStore?: Store;
  __enmyakuAnalysisHydrate?: Promise<void> | null;
  __enmyakuAnalysisHydrated?: boolean;
};

function createStore(): Store {
  return {
    state: "idle",
    lastRunAt: null,
    nextRunAt: null,
    lastError: null,
    autoPromoted: false,
    promotedCount: 0,
    lastResult: null,
    activeRuleSet: structuredClone(DEFAULT_RULE_SET),
    runningSince: null,
    rulesEpoch: 0,
  };
}

export function getAnalysisStore(): Store {
  if (!g.__enmyakuAnalysisStore) {
    g.__enmyakuAnalysisStore = createStore();
  }
  return g.__enmyakuAnalysisStore;
}

/**
 * Load durable activeRuleSet once per process. Skips apply when a concurrent
 * setActiveRuleSet already advanced rulesEpoch (user adopt won the race).
 */
export async function ensureAnalysisStoreHydrated(
  store: Store = getAnalysisStore(),
): Promise<Store> {
  if (g.__enmyakuAnalysisHydrated) return store;
  if (!g.__enmyakuAnalysisHydrate) {
    const epochAtStart = store.rulesEpoch;
    g.__enmyakuAnalysisHydrate = loadDurableActiveRuleSet()
      .then((loaded) => {
        if (loaded && store.rulesEpoch === epochAtStart) {
          store.activeRuleSet = structuredClone(loaded);
          store.promotedCount = loaded.rules.filter((r) => r.enabled).length;
          if (store.promotedCount > 0) {
            store.autoPromoted = true;
          }
        }
      })
      .catch(() => {
        /* keep DEFAULT until a PUT / promote writes */
      })
      .finally(() => {
        g.__enmyakuAnalysisHydrated = true;
      });
  }
  await g.__enmyakuAnalysisHydrate;
  return store;
}

async function persistActiveRuleSet(store: Store): Promise<void> {
  try {
    await saveDurableActiveRuleSet(store.activeRuleSet);
  } catch {
    // In-memory stickies still apply this process; next PUT / promote retries.
  }
}

function slimResult(result: AnalysisRunResult): AnalysisRunResult {
  return {
    ...result,
    ranked: result.ranked.slice(0, 30),
  };
}

export function beginRun(store: Store = getAnalysisStore()): boolean {
  if (store.state === "running") return false;
  store.state = "running";
  store.runningSince = Date.now();
  store.lastError = null;
  return true;
}

export async function finishRunOk(
  result: AnalysisRunResult,
  opts: {
    autoPromote: boolean;
    nextRunAt: number;
  },
  store: Store = getAnalysisStore(),
) {
  const slim = slimResult(result);
  store.lastResult = slim;
  store.lastRunAt = result.asOf;
  store.nextRunAt = opts.nextRunAt;
  store.state = "ok";
  store.runningSince = null;
  store.lastError = null;
  if (opts.autoPromote) {
    // Merge into the live set: adopt passers, demote only on fail evidence.
    // Do not replace with suggestedRuleSet — that disabled every non-winner
    // and wiped user-adopted stickies on each ~5m cycle.
    const merged = mergeAutoPromote(store.activeRuleSet, result.ranked);
    store.activeRuleSet = structuredClone(merged.next);
    store.rulesEpoch += 1;
    store.autoPromoted = true;
    store.promotedCount = merged.promotedCount;
    await persistActiveRuleSet(store);
  }
}

export function finishRunError(
  message: string,
  nextRunAt: number,
  store: Store = getAnalysisStore(),
) {
  store.state = "error";
  store.lastRunAt = Date.now();
  store.nextRunAt = nextRunAt;
  store.lastError = message;
  store.runningSince = null;
  store.autoPromoted = false;
}

export async function setActiveRuleSet(
  set: SignalRuleSet,
  store: Store = getAnalysisStore(),
) {
  await ensureAnalysisStoreHydrated(store);
  store.activeRuleSet = structuredClone(set);
  store.rulesEpoch += 1;
  store.promotedCount = set.rules.filter((r) => r.enabled).length;
  if (store.promotedCount > 0) {
    store.autoPromoted = true;
  }
  await persistActiveRuleSet(store);
}

export function getLoopSnapshot(
  store: Store = getAnalysisStore(),
): AnalysisLoopSnapshot {
  const r = store.lastResult;
  return {
    state: store.state,
    lastRunAt: store.lastRunAt,
    nextRunAt: store.nextRunAt,
    lastError: store.lastError,
    autoPromoted: store.autoPromoted,
    promotedCount: store.promotedCount,
    barCount: r?.barCount ?? null,
    source: r?.source ?? null,
    interval: r?.interval ?? null,
    passedCount: r?.ranked.filter((x) => x.passed).length ?? 0,
    candidateCount: r?.ranked.length ?? 0,
    activeRuleSet: structuredClone(store.activeRuleSet),
    rankedTop: r?.ranked.slice(0, 12) ?? [],
    extractionNoteJa: r?.extraction.noteJa ?? null,
    asOf: r?.asOf ?? null,
  };
}

export function getLastAnalysisResult(
  store: Store = getAnalysisStore(),
): AnalysisRunResult | null {
  return store.lastResult ? structuredClone(store.lastResult) : null;
}
