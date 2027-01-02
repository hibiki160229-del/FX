/** Test helper: a controllable clock and a fake Yahoo feed. */
export type MockBar = { time: number; open: number; high: number; low: number; close: number };

export const WEEKDAY = Date.parse("2026-12-16T03:00:20Z"); // Wednesday
export const WEEKEND = Date.parse("2026-12-19T15:00:20Z"); // Saturday

export function mockMarket(start = WEEKDAY) {
  const m = { now: start, price: 150, quoteTime: null as number | null, bars: {} as Record<string, MockBar[]> };
  Date.now = () => m.now;
  globalThis.fetch = (async (input: string | URL) => {
    const url = new URL(String(input));
    if (!url.hostname.includes("yahoo")) return new Response("", { status: 404 });
    if (url.searchParams.get("range") === "5m") {
      const meta = { regularMarketPrice: m.price, regularMarketTime: Math.floor((m.quoteTime ?? m.now) / 1000) };
      return Response.json({ chart: { result: [{ meta }] } });
    }
    const bars = m.bars[url.searchParams.get("interval") ?? ""] ?? [];
    const col = (k: keyof MockBar) => bars.map((b) => b[k]);
    return Response.json({
      chart: { result: [{ timestamp: col("time"), indicators: { quote: [{ open: col("open"), high: col("high"), low: col("low"), close: col("close") }] } }] },
    });
  }) as typeof fetch;
  return m;
}

export function clearMarketCaches() {
  const g = globalThis as Record<string, unknown>;
  g.__enmyakuOhlcvCache = new Map();
  g.__enmyakuFormingBars = new Map();
  g.__enmyakuPushCooldown = new Map();
  g.__enmyakuLiveQuote = null;
  g.__enmyakuQuoteFetchedAt = 0;
}
