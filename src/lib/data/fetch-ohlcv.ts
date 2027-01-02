import type { OhlcvBar } from "@/lib/types";
import { fetchOandaOhlcv, isOandaConfigured } from "@/lib/providers/oanda";
import {
  fetchTwelveDataOhlcv,
  isTwelveDataConfigured,
} from "@/lib/providers/twelve-data";
import type { PriceSourceId } from "@/lib/providers/types";
import { cleanBars } from "@/lib/realtime/market-hours";
import { generateMockOhlcv } from "./mock-ohlcv";

/**
 * In-memory OHLCV cache TTL — guards Twelve Data / Yahoo / OANDA / analyze fan-out.
 * Aligned with near-realtime desk poll (15–60s).
 */
export const OHLCV_CACHE_TTL_MS = 15 * 1000;

export type OhlcvPayload = {
  bars: OhlcvBar[];
  source: PriceSourceId;
  pair: "USD/JPY";
  interval: string;
  asOf: number;
};

type YahooChart = {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }>;
      };
    }>;
  };
};

type CacheEntry = { payload: OhlcvPayload; expiresAt: number };

const g = globalThis as typeof globalThis & {
  __enmyakuOhlcvCache?: Map<string, CacheEntry>;
  __enmyakuOhlcvInflight?: Map<string, Promise<OhlcvPayload>>;
};

/** Short enough that each once-a-minute cron call sees fresh bars. */
function ttlFor(interval: string): number {
  return interval === "1m" || interval === "2m" ? OHLCV_CACHE_TTL_MS : 45_000;
}

/** Keeps Twelve Data near 50–150 credits a day, inside the free 800. */
const TWELVE_CACHE_TTL_MS = 30 * 60_000;

function cacheMap(): Map<string, CacheEntry> {
  if (!g.__enmyakuOhlcvCache) g.__enmyakuOhlcvCache = new Map();
  return g.__enmyakuOhlcvCache;
}

function cacheKey(range: string, interval: string) {
  return `${range}|${interval}`;
}

async function fetchYahooOhlcv(
  range: string,
  interval: string,
): Promise<OhlcvPayload> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/USDJPY=X?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "EnmyakuFX/1.0" },
    next: { revalidate: 15 },
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`yahoo ${res.status}`);
  const json = (await res.json()) as YahooChart;
  const result = json.chart?.result?.[0];
  const ts = result?.timestamp;
  const q = result?.indicators?.quote?.[0];
  if (!ts || !q?.close) throw new Error("empty yahoo payload");

  const bars: OhlcvBar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const open = q.open?.[i];
    const high = q.high?.[i];
    const low = q.low?.[i];
    const close = q.close?.[i];
    if (
      open == null ||
      high == null ||
      low == null ||
      close == null ||
      !Number.isFinite(open) ||
      !Number.isFinite(close)
    ) {
      continue;
    }
    bars.push({
      time: ts[i],
      open,
      high,
      low,
      close,
      volume: q.volume?.[i] ?? 0,
    });
  }
  const cleaned = cleanBars(bars, interval);
  if (cleaned.length < 40) throw new Error("too few bars");

  return {
    bars: cleaned,
    source: "yahoo",
    pair: "USD/JPY",
    interval,
    asOf: Date.now(),
  };
}

async function fetchUsdJpyOhlcvUncached(
  range: string,
  interval: string,
  preferTwelve: boolean,
): Promise<OhlcvPayload> {
  // Polling every minute would spend the free 800 daily credits within
  // hours, so only slow callers (analysis) ask Twelve Data first.
  if (preferTwelve && isTwelveDataConfigured()) {
    try {
      const td = await fetchTwelveDataOhlcv(range, interval);
      if (td) return td;
    } catch {
      // fall through to Yahoo
    }
  }

  try {
    return await fetchYahooOhlcv(range, interval);
  } catch {
    if (!preferTwelve && isTwelveDataConfigured()) {
      try {
        const td = await fetchTwelveDataOhlcv(range, interval);
        if (td) return td;
      } catch {
        // fall through
      }
    }
    // Prefer OANDA practice candles when Yahoo fails and secrets are set.
    if (isOandaConfigured()) {
      try {
        const oanda = await fetchOandaOhlcv(range, interval);
        if (oanda) return oanda;
      } catch {
        // fall through to sample
      }
    }
    return {
      bars: generateMockOhlcv(240),
      source: "sample",
      pair: "USD/JPY",
      interval,
      asOf: Date.now(),
    };
  }
}

async function cachedFetch(
  key: string,
  ttl: number,
  load: () => Promise<OhlcvPayload>,
): Promise<OhlcvPayload> {
  const map = cacheMap();
  const hit = map.get(key);
  // Never reuse bars fetched before the current minute began.
  const sameMinute =
    hit && Math.floor(hit.payload.asOf / 60_000) === Math.floor(Date.now() / 60_000);
  if (hit && hit.expiresAt > Date.now() && (sameMinute || ttl >= TWELVE_CACHE_TTL_MS)) {
    return hit.payload;
  }
  const inflight = (g.__enmyakuOhlcvInflight ??= new Map());
  const running = inflight.get(key);
  if (running) return running;
  const job = load()
    .then((payload) => {
      const keep = payload.source === "sample" ? OHLCV_CACHE_TTL_MS : ttl;
      map.set(key, { payload, expiresAt: Date.now() + keep });
      return payload;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

export async function fetchUsdJpyOhlcv(
  range = "1mo",
  interval = "1h",
): Promise<OhlcvPayload> {
  return cachedFetch(cacheKey(range, interval), ttlFor(interval), () =>
    fetchUsdJpyOhlcvUncached(range, interval, false),
  );
}

/** Long history for the analysis loop: Twelve Data first, cached 30 minutes. */
export async function fetchAnalysisOhlcv(
  range: string,
  interval: string,
): Promise<OhlcvPayload> {
  return cachedFetch(`analysis|${cacheKey(range, interval)}`, TWELVE_CACHE_TTL_MS, () =>
    fetchUsdJpyOhlcvUncached(range, interval, true),
  );
}

/** Bars from one named provider only, for settlement. Null on failure. */
export async function fetchSettleOhlcv(
  range: string,
  interval: string,
  source: string,
): Promise<OhlcvPayload | null> {
  const shared = cacheMap().get(cacheKey(range, interval));
  if (
    shared &&
    shared.payload.source === source &&
    shared.expiresAt > Date.now() &&
    Math.floor(shared.payload.asOf / 60_000) === Math.floor(Date.now() / 60_000)
  ) {
    return shared.payload;
  }
  try {
    const payload = await cachedFetch(`settle|${source}|${cacheKey(range, interval)}`, OHLCV_CACHE_TTL_MS, async () => {
      const got =
        source === "yahoo"
          ? await fetchYahooOhlcv(range, interval)
          : source === "oanda"
            ? await fetchOandaOhlcv(range, interval)
            : null;
      if (!got) throw new Error("no bars");
      return got;
    });
    return payload;
  } catch {
    return null;
  }
}
