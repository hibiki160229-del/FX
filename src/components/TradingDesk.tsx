"use client";

import { AutoAnalysis } from "@/components/AutoAnalysis";
import { CandlestickChart } from "@/components/CandlestickChart";
import { EntryAlerts } from "@/components/EntryAlerts";
import { IndicatorToggles } from "@/components/IndicatorToggles";
import { PaperTrading } from "@/components/PaperTrading";
import { SignalHints } from "@/components/SignalHints";
import { buildEntryAlerts, type EntryAlert } from "@/lib/alerts";
import { loadSignalRuleSet } from "@/lib/analysis";
import type { OhlcvPayload } from "@/lib/data/fetch-ohlcv";
import type { LiveQuote, ProviderStatus } from "@/lib/providers/types";
import {
  applyTakeProfitStopLoss,
  openMarket,
} from "@/lib/paper/broker";
import { loadPaperState, savePaperState } from "@/lib/paper/storage";
import {
  applyLiveMark,
  DESK_CHART_MAX_BARS,
  DESK_FRESH_MS,
  DESK_HIDDEN_POLL_MS,
  DESK_OHLCV_INTERVAL,
  DESK_OHLCV_RANGE,
  DESK_POLL_MS,
  intervalLabelJa,
  LIVE_FRESH_MS,
  LIVE_HIDDEN_POLL_MS,
  LIVE_POLL_MS,
} from "@/lib/realtime";
import {
  DEFAULT_RULE_SET,
  evaluateSignals,
  latestBias,
  type SignalRuleSet,
} from "@/lib/signals";
import type { IndicatorState, PaperState } from "@/lib/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const DEFAULT_INDICATORS: IndicatorState = {
  ma: true,
  ema: false,
  rsi: true,
  macd: false,
  bb: true,
};

const DEFAULT_SIGNAL_LOTS = 1;

type Props = {
  initial: OhlcvPayload;
};

type PricingApiResponse = {
  configured: boolean;
  quote: LiveQuote | null;
  status: ProviderStatus;
};

function formatUpdatedAt(ms: number) {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleTimeString("ja-JP");
  }
}

function ohlcvSourceLabel(source: OhlcvPayload["source"]) {
  if (source === "twelve_data") return "Twelve Data 足";
  if (source === "oanda") return "OANDA デモ足";
  if (source === "yahoo") return "Yahoo 足";
  return "サンプルデータ";
}

function yen(n: number) {
  return new Intl.NumberFormat("ja-JP", {
    style: "currency",
    currency: "JPY",
    maximumFractionDigits: 0,
  }).format(n);
}

export function TradingDesk({ initial }: Props) {
  const [payload, setPayload] = useState(initial);
  const [liveQuote, setLiveQuote] = useState<LiveQuote | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(
    null,
  );
  const [indicators, setIndicators] = useState<IndicatorState>(DEFAULT_INDICATORS);
  const [paper, setPaper] = useState<PaperState | null>(null);
  const [ruleSet, setRuleSet] = useState<SignalRuleSet>(DEFAULT_RULE_SET);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [pollError, setPollError] = useState<string | null>(null);
  const [deskFlash, setDeskFlash] = useState<string | null>(null);
  const inFlight = useRef(false);
  const autoCloseKey = useRef("");

  useEffect(() => {
    setPaper(loadPaperState());
    setRuleSet(loadSignalRuleSet());
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);

  const liveBars = useMemo(() => {
    if (!liveQuote) return payload.bars;
    return applyLiveMark(payload.bars, liveQuote, 60);
  }, [payload.bars, liveQuote]);

  const mark = liveQuote?.mid ?? liveBars.at(-1)?.close ?? 0;
  const hints = useMemo(
    () => evaluateSignals(liveBars, ruleSet),
    [liveBars, ruleSet],
  );
  const entryAlerts = useMemo(
    () => buildEntryAlerts(hints, liveBars, mark),
    [hints, liveBars, mark],
  );
  const bias = latestBias(hints);
  const chartBars = useMemo(() => {
    if (liveBars.length <= DESK_CHART_MAX_BARS) return liveBars;
    return liveBars.slice(-DESK_CHART_MAX_BARS);
  }, [liveBars]);

  const quoteAgeMs = liveQuote ? now - liveQuote.time : Number.POSITIVE_INFINITY;
  const quoteLive = Boolean(liveQuote && quoteAgeMs <= LIVE_FRESH_MS);
  const ohlcvAgeMs = now - payload.asOf;
  const ohlcvLive = ohlcvAgeMs <= DESK_FRESH_MS;
  const isLive = quoteLive || ohlcvLive;
  const updatedAt = liveQuote?.time ?? payload.asOf;
  const intervalJa = intervalLabelJa(payload.interval);

  const commitPaper = useCallback((next: PaperState, message?: string) => {
    savePaperState(next);
    setPaper(next);
    if (message) {
      setDeskFlash(message);
      window.setTimeout(() => setDeskFlash(null), 2800);
    }
  }, []);

  // Auto TP/SL close against live mark.
  useEffect(() => {
    if (!paper || !Number.isFinite(mark) || paper.positions.length === 0) return;
    const { state: next, closed } = applyTakeProfitStopLoss(paper, mark);
    if (closed.length === 0) return;
    const key = closed.map((c) => `${c.id}:${c.reason}`).join("|");
    if (key === autoCloseKey.current) return;
    autoCloseKey.current = key;
    const msg = closed
      .map((c) =>
        c.reason === "tp"
          ? `利確自動決済 ${yen(c.pnl)}`
          : `損切自動決済 ${yen(c.pnl)}`,
      )
      .join(" · ");
    commitPaper(next, msg);
  }, [paper, mark, commitPaper]);

  const tradeFromAlert = useCallback(
    (alert: EntryAlert) => {
      if (!paper || !Number.isFinite(mark) || mark <= 0) return;
      const side = alert.side === "long" ? "buy" : "sell";
      const next = openMarket(paper, side, DEFAULT_SIGNAL_LOTS, mark, {
        takeProfit: alert.takeProfit,
        stopLoss: alert.stopLoss,
        note: `シグナル・${alert.title}`,
      });
      if (next === paper) {
        setDeskFlash("注文を受け付けられませんでした（レートまたはロットを確認）");
        window.setTimeout(() => setDeskFlash(null), 2200);
        return;
      }
      commitPaper(
        next,
        `${alert.labelJa}ペーパー発注 ${DEFAULT_SIGNAL_LOTS} lot @ ${mark.toFixed(3)}（TP ${alert.takeProfit.toFixed(3)} / SL ${alert.stopLoss.toFixed(3)}）`,
      );
      const el = document.getElementById("paper-trading");
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
    [paper, mark, commitPaper],
  );

  const refresh = useCallback(async (opts?: { silent?: boolean }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (!opts?.silent) setLoading(true);
    try {
      const qs = new URLSearchParams({
        range: DESK_OHLCV_RANGE,
        interval: DESK_OHLCV_INTERVAL,
      });
      const res = await fetch(`/api/ohlcv?${qs}`, { cache: "no-store" });
      if (!res.ok) {
        setPollError("相場データの取得に失敗しました");
        return;
      }
      const json = (await res.json()) as OhlcvPayload;
      setPayload(json);
      setPollError(null);
    } catch {
      setPollError("相場データの取得に失敗しました");
    } finally {
      inFlight.current = false;
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  // Near-realtime OHLCV poll while desk is open; slower when tab hidden.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const schedule = (ms: number) => {
      if (cancelled) return;
      timer = setTimeout(tick, ms);
    };

    const tick = () => {
      if (cancelled) return;
      const hidden =
        typeof document !== "undefined" &&
        document.visibilityState === "hidden";
      void refresh({ silent: true }).finally(() => {
        schedule(hidden ? DESK_HIDDEN_POLL_MS : DESK_POLL_MS);
      });
    };

    schedule(DESK_POLL_MS);

    const onVis = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer);
        void refresh({ silent: true }).finally(() => schedule(DESK_POLL_MS));
      }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [refresh]);

  // Live quote SSE (Yahoo primary) with REST poll fallback.
  useEffect(() => {
    let cancelled = false;
    let es: EventSource | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let polling = false;
    let sseErrors = 0;

    const applyPricing = (body: PricingApiResponse) => {
      if (cancelled) return;
      setProviderStatus(body.status);
      if (body.quote) setLiveQuote(body.quote);
    };

    const pollOnce = async () => {
      try {
        const res = await fetch("/api/pricing", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as PricingApiResponse;
        applyPricing(json);
        return json;
      } catch {
        return null;
      }
    };

    const schedulePoll = () => {
      if (cancelled || !polling) return;
      const hidden =
        typeof document !== "undefined" &&
        document.visibilityState === "hidden";
      pollTimer = setTimeout(() => {
        void pollOnce().finally(schedulePoll);
      }, hidden ? LIVE_HIDDEN_POLL_MS : LIVE_POLL_MS);
    };

    const startPoll = () => {
      if (polling) return;
      polling = true;
      if (es) {
        es.close();
        es = null;
      }
      void pollOnce().finally(schedulePoll);
    };

    const startSse = () => {
      try {
        es = new EventSource("/api/pricing/stream");
        es.addEventListener("quote", (ev) => {
          sseErrors = 0;
          try {
            const quote = JSON.parse((ev as MessageEvent).data) as LiveQuote;
            if (!cancelled) setLiveQuote(quote);
          } catch {
            // ignore
          }
        });
        es.addEventListener("status", (ev) => {
          sseErrors = 0;
          try {
            const status = JSON.parse(
              (ev as MessageEvent).data,
            ) as ProviderStatus;
            if (!cancelled) setProviderStatus(status);
          } catch {
            // ignore
          }
        });
        es.onerror = () => {
          sseErrors += 1;
          if (sseErrors >= 3) startPoll();
        };
      } catch {
        startPoll();
      }
    };

    void (async () => {
      await pollOnce();
      if (cancelled) return;
      startSse();
    })();

    return () => {
      cancelled = true;
      polling = false;
      if (es) es.close();
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, []);

  const liveLabel = quoteLive
    ? liveQuote?.source === "oanda"
      ? liveQuote.mode === "stream"
        ? "OANDA ティック"
        : liveQuote.mode === "candle"
          ? "OANDA S5"
          : "OANDA ライブ"
      : liveQuote?.source === "yahoo"
        ? "Yahoo ライブ"
        : "ライブ"
    : isLive
      ? "ライブ"
      : "遅延";

  const feedNote =
    providerStatus?.detailJa ??
    "Yahoo Finance 準リアルタイム優先（APIキー不要）。Twelve Data はキーがあるとき足履歴を延長。";

  const activeRules = ruleSet.rules
    .filter((r) => r.enabled)
    .map((r) => r.labelJa)
    .join(" · ");

  return (
    <div className="desk">
      <header className="desk__toolbar">
        <div className="desk__meta">
          <span className="desk__pair">USD/JPY</span>
          <span className="desk__price">{mark.toFixed(3)}</span>
          <span
            className={`desk__live ${isLive ? "is-live" : "is-stale"}`}
            title={feedNote}
          >
            <span className="desk__live-dot" aria-hidden />
            {liveLabel}
          </span>
          <span className="desk__updated">
            最終更新 {formatUpdatedAt(updatedAt)}
          </span>
          <span
            className={`desk__source ${payload.source === "sample" ? "is-sample" : ""} desk__source--${payload.source}`}
          >
            {ohlcvSourceLabel(payload.source)}
            · {intervalJa}
          </span>
          {liveQuote && (
            <span
              className={`desk__source desk__source--live desk__source--${liveQuote.source}`}
              title={feedNote}
            >
              {liveQuote.source === "oanda" ? "OANDA" : "Yahoo"}
              {" · "}
              bid {liveQuote.bid.toFixed(3)} / ask {liveQuote.ask.toFixed(3)}
            </span>
          )}
          {bias && (
            <span className={`desk__bias desk__bias--${bias.side}`}>
              {bias.side === "long" ? "買い優勢" : "売り優勢"}
            </span>
          )}
          {entryAlerts[0] && (
            <a
              className={`desk__bias desk__bias--${entryAlerts[0].side}`}
              href="#entry-alerts"
            >
              {entryAlerts[0].labelJa}タイミングあり
            </a>
          )}
        </div>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => void refresh()}
          disabled={loading}
        >
          {loading ? "更新中…" : "データ更新"}
        </button>
      </header>

      {pollError && (
        <p className="desk__poll-error" role="status">
          {pollError}（前回データを表示中）
        </p>
      )}

      {deskFlash && (
        <p className="desk__flash" role="status">
          {deskFlash}
        </p>
      )}

      <p className="desk__freshness-note">
        {feedNote} 価格はシグナルとエントリーに即反映。チャート足は約{" "}
        {Math.round(DESK_POLL_MS / 1000)} 秒ごとに再取得（{intervalJa}）。
        稼働ルール: {activeRules || "なし"}。
      </p>

      <EntryAlerts alerts={entryAlerts} onTrade={tradeFromAlert} />

      <IndicatorToggles value={indicators} onChange={setIndicators} />

      <div className="desk__chart-wrap desk__chart-wrap--hero">
        <CandlestickChart bars={chartBars} indicators={indicators} />
      </div>

      <div className="desk__panels">
        <section className="desk__panel">
          <h2>ペーパー取引</h2>
          <p className="desk__panel-lead">
            仮想資金での成行売買。シグナルから発注すると利確・損切を建玉に保持し、到達で自動決済します。
          </p>
          {paper ? (
            <PaperTrading
              state={paper}
              mark={mark}
              bars={liveBars}
              onChange={(next) => {
                savePaperState(next);
                setPaper(next);
              }}
            />
          ) : (
            <p className="paper__empty">口座を準備中…</p>
          )}
        </section>

        <section className="desk__panel">
          <h2>シグナルヒント</h2>
          <p className="desk__panel-lead">
            BT通過ルール（H1: BB×2.5 · フェイクブレイクLB12 · RSI14）に基づく短文。自動発注はしません。
          </p>
          <SignalHints hints={hints} />
        </section>
      </div>

      <section id="auto-analysis" className="desk__panel desk__panel--wide desk__panel--secondary">
        <h2>常時自動分析</h2>
        <p className="desk__panel-lead">
          バックグラウンドで履歴を定期評価し、通過ルールをシグナルに載せ続けます。ワンショット実行は不要です。
        </p>
        <AutoAnalysis ruleSet={ruleSet} onRuleSetChange={setRuleSet} />
      </section>
    </div>
  );
}
