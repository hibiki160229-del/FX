"use client";

import { AutoAnalysis } from "@/components/AutoAnalysis";
import { CandlestickChart } from "@/components/CandlestickChart";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { EntryAlerts } from "@/components/EntryAlerts";
import { IndicatorToggles } from "@/components/IndicatorToggles";
import {
  FixedPnlPanel,
  type FixedPnlRemoteRow,
} from "@/components/FixedPnlPanel";
import { NoticeFeed, noticeAsAlert } from "@/components/NoticeFeed";
import { PaperTrading } from "@/components/PaperTrading";
import { PnlTracker } from "@/components/PnlTracker";
import { PushEnable } from "@/components/PushEnable";
import { SignalHints } from "@/components/SignalHints";
import { SignalPnlPanel } from "@/components/SignalPnlPanel";
import { buildEntryAlerts, type EntryAlert } from "@/lib/alerts";
import { loadSignalRuleSet } from "@/lib/analysis";
import type { OhlcvPayload } from "@/lib/data/fetch-ohlcv";
import type { LiveQuote, ProviderStatus } from "@/lib/providers/types";
import { fetchApiJson } from "@/lib/client/api-json";
import {
  clearNotices,
  filterNoticesFromCutoff,
  loadNotices,
  markAllNoticesRead,
  mergeRemoteNotices,
  prependNotice,
  unreadCount,
  type SignalNotice,
} from "@/lib/notices";
import {
  applyTakeProfitStopLoss,
  openMarket,
  paperBookSize,
} from "@/lib/paper/broker";
import { isUsableMark } from "@/lib/paper/zones";
import { loadPaperState, savePaperState } from "@/lib/paper/storage";
import {
  loadFixedPnlLocal,
  mergeFixedPnlRows,
  saveFixedPnlLocal,
  type FixedPnlLocalRow,
} from "@/lib/pnl/fixed-storage";
import type { FloatingPnlState } from "@/lib/push/floating-pnl-store";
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
  MULTI_TF_SIGNAL_POLL_MS,
} from "@/lib/realtime";
import {
  DEFAULT_RULE_SET,
  evaluateSignals,
  latestBias,
  type SignalRuleSet,
} from "@/lib/signals";
import type { IndicatorState, PaperState, SignalHint } from "@/lib/types";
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
  const [notices, setNotices] = useState<SignalNotice[]>([]);
  const [remoteFixed, setRemoteFixed] = useState<FixedPnlRemoteRow[]>([]);
  const [remoteFloating, setRemoteFloating] = useState<FloatingPnlState | null>(
    null,
  );
  const [noticeSync, setNoticeSync] = useState<
    "idle" | "ok" | "auth" | "error"
  >("idle");
  const [watcherAt, setWatcherAt] = useState<number | null>(null);
  const [multiTfHints, setMultiTfHints] = useState<SignalHint[]>([]);
  const [multiTfAlerts, setMultiTfAlerts] = useState<EntryAlert[]>([]);
  const inFlight = useRef(false);
  const autoCloseKey = useRef("");
  const uploadedLocalNotices = useRef(false);
  const uploadedLocalPaper = useRef(false);
  const uploadedLocalFixed = useRef(false);

  useEffect(() => {
    setPaper(loadPaperState());
    setRuleSet(loadSignalRuleSet());
    setNotices(loadNotices());
    // Seed 固定仮損益 from device cache before server round-trip so a wiped
    // / empty Postgres response cannot flash "履歴なし".
    const cachedFixed = loadFixedPnlLocal();
    if (cachedFixed.length > 0) {
      setRemoteFixed(cachedFixed as FixedPnlRemoteRow[]);
    }
  }, []);

  const adoptServerPaper = useCallback((remote: PaperState | null | undefined) => {
    if (!remote) return;
    setPaper((prev) => {
      const local = prev ?? loadPaperState();
      const localSize = paperBookSize(local);
      const remoteSize = paperBookSize(remote);
      // Empty local shell must never block a richer durable book.
      if (localSize === 0 && remoteSize > 0) {
        savePaperState(remote);
        return remote;
      }
      // Keep local history when remote is empty/sparse after a wipe.
      if (remoteSize === 0 && localSize > 0) return local;
      if (remote.updatedAt < local.updatedAt) return local;
      if (remote.updatedAt === local.updatedAt && remoteSize < localSize) {
        return local;
      }
      if (remote.updatedAt > local.updatedAt && remoteSize < localSize) {
        return local;
      }
      savePaperState(remote);
      return remote;
    });
  }, []);

  // Pull server お知らせ + fixed PnL + paper (cross-device; localStorage is per-browser).
  // Also push this device's local feed once so phone can catch up after deploy.
  useEffect(() => {
    let cancelled = false;

    const uploadLocal = async (local: SignalNotice[]) => {
      if (uploadedLocalNotices.current || local.length === 0) return;
      const result = await fetchApiJson<{ ok?: boolean }>(
        "/api/signals/notice",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            syncOnly: true,
            alerts: local.map((n) => ({
              id: n.id,
              side: n.side,
              labelJa: n.labelJa,
              title: n.title,
              entryPrice: n.entryPrice,
              takeProfit: n.takeProfit,
              stopLoss: n.stopLoss,
              rewardR: n.rewardR,
              strength: n.strength,
              reasons: n.reasons,
              at: n.at,
              receivedAt: n.receivedAt,
              risk: Math.abs(n.entryPrice - n.stopLoss) || 1,
            })),
          }),
        },
      );
      if (result.ok) {
        uploadedLocalNotices.current = true;
      } else if (result.reason === "auth_required") {
        setNoticeSync("auth");
      }
    };

    const uploadLocalFixedOnce = async (
      remote: FixedPnlLocalRow[],
      local: FixedPnlLocalRow[],
    ) => {
      if (uploadedLocalFixed.current) return;
      const remoteKeys = new Set(remote.map((r) => r.key));
      const missing = local.filter((r) => !remoteKeys.has(r.key));
      if (missing.length === 0) {
        uploadedLocalFixed.current = true;
        return;
      }
      const result = await fetchApiJson<{ ok?: boolean }>("/api/pnl/fixed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: missing.map((r) => ({
            key: r.key,
            title: r.title,
            when: r.when,
            zone: r.zone,
            pnl: r.pnl,
            kind: r.kind,
            side: r.side ?? "long",
            valuedAt: r.valuedAt ?? r.when,
          })),
        }),
      });
      if (result.ok) uploadedLocalFixed.current = true;
    };

    const uploadLocalPaperOnce = async (remote: PaperState | undefined) => {
      if (uploadedLocalPaper.current) return;
      const local = loadPaperState();
      const localSize = paperBookSize(local);
      if (localSize === 0) {
        uploadedLocalPaper.current = true;
        return;
      }
      const remoteSize = remote ? paperBookSize(remote) : 0;
      // Catch up after wipe: local richer, or remote empty.
      if (remoteSize >= localSize && remote && remote.updatedAt >= local.updatedAt) {
        uploadedLocalPaper.current = true;
        return;
      }
      const result = await fetchApiJson<{ paper?: PaperState }>("/api/paper", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paper: local }),
      });
      if (result.ok) uploadedLocalPaper.current = true;
    };

    const sync = async () => {
      const localNotices = loadNotices();
      const localFixed = loadFixedPnlLocal();
      await uploadLocal(localNotices);
      if (cancelled) return;

      const result = await fetchApiJson<{
        notices: SignalNotice[];
        fixedPnl?: FixedPnlRemoteRow[];
        paper?: PaperState;
        floatingPnl?: FloatingPnlState | null;
        serverMark?: number | null;
        serverMarkAt?: number | null;
        watcherAt?: number | null;
      }>("/api/signals/recent", { cache: "no-store" });
      if (cancelled) return;
      if (!result.ok) {
        setNoticeSync(
          result.reason === "auth_required" ? "auth" : "error",
        );
        return;
      }
      setNoticeSync("ok");
      if (
        typeof result.data.watcherAt === "number" &&
        Number.isFinite(result.data.watcherAt)
      ) {
        setWatcherAt(result.data.watcherAt);
      }
      setNotices((prev) => {
        const { items, added } = mergeRemoteNotices(
          prev,
          result.data.notices ?? [],
        );
        return added > 0 ? items : prev;
      });
      const remoteFixedRows = Array.isArray(result.data.fixedPnl)
        ? (result.data.fixedPnl as FixedPnlLocalRow[])
        : [];
      // Never replace a richer device cache with an empty server list (wipe).
      const mergedFixed = mergeFixedPnlRows(localFixed, remoteFixedRows);
      saveFixedPnlLocal(mergedFixed);
      setRemoteFixed(mergedFixed as FixedPnlRemoteRow[]);
      await uploadLocalFixedOnce(remoteFixedRows, localFixed);
      if (cancelled) return;
      if (result.data.floatingPnl && isUsableMark(result.data.floatingPnl.mark)) {
        setRemoteFloating(result.data.floatingPnl);
      } else if (
        result.data.serverMark != null &&
        isUsableMark(result.data.serverMark)
      ) {
        setRemoteFloating({
          mark: result.data.serverMark,
          updatedAt: result.data.serverMarkAt ?? Date.now(),
          signals: [],
          positions: [],
        });
      }
      await uploadLocalPaperOnce(result.data.paper);
      if (cancelled) return;
      adoptServerPaper(result.data.paper);
    };

    void sync();
    const id = window.setInterval(() => void sync(), 30_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
    };
  }, [adoptServerPaper]);

  // Surface desk-core + HOLD packs on 5m/15m/30m/1h (floors unchanged).
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const pull = async () => {
      try {
        const res = await fetch("/api/signals/multi", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as {
          ok?: boolean;
          hints?: SignalHint[];
          alerts?: EntryAlert[];
        };
        if (!json.ok || cancelled) return;
        setMultiTfHints(json.hints ?? []);
        setMultiTfAlerts(json.alerts ?? []);
      } catch {
        // ignore — chart 1m hints still work
      } finally {
        if (!cancelled) {
          timer = setTimeout(pull, MULTI_TF_SIGNAL_POLL_MS);
        }
      }
    };

    void pull();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);

  const liveBars = useMemo(() => {
    if (!liveQuote) return payload.bars;
    return applyLiveMark(payload.bars, liveQuote, 60);
  }, [payload.bars, liveQuote]);

  // Live SSE mid wins while the desk is open. Otherwise use the always-on
  // server MTM mark so シグナル仮損益 matches what moved while the tab was
  // closed (OHLCV last close can lag far behind the watcher quote).
  const liveMid =
    liveQuote && isUsableMark(liveQuote.mid) ? liveQuote.mid : null;
  const serverMid =
    remoteFloating && isUsableMark(remoteFloating.mark)
      ? remoteFloating.mark
      : null;
  const barClose = liveBars.at(-1)?.close ?? 0;
  const mark = liveMid ?? serverMid ?? (isUsableMark(barClose) ? barClose : 0);
  const markSource: "live" | "server" | "bar" | "none" = liveMid
    ? "live"
    : serverMid
      ? "server"
      : isUsableMark(barClose)
        ? "bar"
        : "none";
  const chartHints = useMemo(
    () =>
      evaluateSignals(liveBars, ruleSet, {
        interval: payload.interval || DESK_OHLCV_INTERVAL,
      }),
    [liveBars, ruleSet, payload.interval],
  );
  const hints = useMemo(() => {
    const seen = new Set(chartHints.map((h) => h.id));
    const merged = [...chartHints];
    for (const h of multiTfHints) {
      if (!seen.has(h.id)) {
        seen.add(h.id);
        merged.push(h);
      }
    }
    return merged.sort((a, b) => b.strength - a.strength);
  }, [chartHints, multiTfHints]);
  const chartEntryAlerts = useMemo(
    () => buildEntryAlerts(chartHints, liveBars, mark),
    [chartHints, liveBars, mark],
  );
  const entryAlerts = useMemo(() => {
    const seen = new Set(chartEntryAlerts.map((a) => a.id));
    const merged = [...chartEntryAlerts];
    for (const a of multiTfAlerts) {
      if (!seen.has(a.id)) {
        seen.add(a.id);
        merged.push(a);
      }
    }
    return merged;
  }, [chartEntryAlerts, multiTfAlerts]);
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

  const persistPaperRemote = useCallback((next: PaperState) => {
    void fetchApiJson<{ paper?: PaperState; accepted?: boolean }>(
      "/api/paper",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paper: next }),
      },
    ).then((result) => {
      if (result.ok && result.data.paper) {
        adoptServerPaper(result.data.paper);
      }
    });
  }, [adoptServerPaper]);

  const commitPaper = useCallback(
    (next: PaperState, message?: string) => {
      savePaperState(next);
      setPaper(next);
      persistPaperRemote(next);
      if (message) {
        setDeskFlash(message);
        window.setTimeout(() => setDeskFlash(null), 2800);
      }
    },
    [persistPaperRemote],
  );

  // Auto TP/SL only against a live quote mid — never the SSR/OHLCV last
  // close alone (WEB refresh can be past TP/SL while the true mid is not).
  // Server watcher also closes while the tab is gone; this keeps the open desk snappy.
  useEffect(() => {
    if (!paper || liveMid == null || paper.positions.length === 0) return;
    const { state: next, closed } = applyTakeProfitStopLoss(paper, liveMid);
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
  }, [paper, liveMid, commitPaper]);

  const tradeFromAlert = useCallback(
    (alert: EntryAlert) => {
      if (!paper || !Number.isFinite(mark) || mark <= 0) return;
      if (paper.positions.some((p) => p.sourceAlertId === alert.id)) {
        setDeskFlash("このシグナルは既に自動ペーパー発注済みです");
        window.setTimeout(() => setDeskFlash(null), 2200);
        return;
      }
      const side = alert.side === "long" ? "buy" : "sell";
      const next = openMarket(paper, side, DEFAULT_SIGNAL_LOTS, mark, {
        takeProfit: alert.takeProfit,
        stopLoss: alert.stopLoss,
        note: `シグナル・${alert.title}`,
        sourceAlertId: alert.id,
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

  const pushNotice = useCallback(
    (alert: EntryAlert) => {
      setNotices((prev) => {
        const { items, added } = prependNotice(prev, alert);
        return added ? items : prev;
      });
      // Fan-out: durable notice + auto paper fill + Web Push
      void fetchApiJson<{
        paper?: PaperState;
        paperOpened?: boolean;
      }>("/api/signals/notice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alert }),
      }).then((result) => {
        if (result.ok && result.data.paper) {
          adoptServerPaper(result.data.paper);
          if (result.data.paperOpened) {
            setDeskFlash(
              `${alert.labelJa}を自動ペーパー発注しました（タブを閉じても記録されます）`,
            );
            window.setTimeout(() => setDeskFlash(null), 3200);
          }
        }
      });
    },
    [adoptServerPaper],
  );

  const tradeFromNotice = useCallback(
    (notice: SignalNotice) => {
      tradeFromAlert(noticeAsAlert(notice));
    },
    [tradeFromAlert],
  );

  // Badge / feed use 11/30 Tokyo+ only; raw `notices` stays for merge/storage.
  const feedNotices = useMemo(
    () => filterNoticesFromCutoff(notices),
    [notices],
  );
  const noticeUnread = unreadCount(feedNotices);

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
      if (body.quote && isUsableMark(body.quote.mid)) {
        setLiveQuote(body.quote);
      }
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
      if (cancelled || polling) return;
      try {
        // Close any prior stream so the browser does not auto-reconnect in
        // parallel (reconnect storms trip SSE connection limits → 429).
        if (es) {
          es.close();
          es = null;
        }
        es = new EventSource("/api/pricing/stream");
        es.addEventListener("quote", (ev) => {
          sseErrors = 0;
          try {
            const quote = JSON.parse((ev as MessageEvent).data) as LiveQuote;
            if (!cancelled && isUsableMark(quote.mid)) setLiveQuote(quote);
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
          if (es) {
            es.close();
            es = null;
          }
          if (sseErrors >= 3) {
            startPoll();
            return;
          }
          const backoffMs = Math.min(8_000, 1_000 * 2 ** (sseErrors - 1));
          window.setTimeout(() => {
            if (!cancelled && !polling) startSse();
          }, backoffMs);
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
          {bias && (
            <span className={`desk__bias desk__bias--${bias.side}`}>
              {bias.side === "long" ? "買い優勢" : "売り優勢"}
            </span>
          )}
          <a className="desk__notice-link" href="#pnl-tracker">
            損益
          </a>
          <a className="desk__notice-link" href="#notices">
            お知らせ
            {noticeUnread > 0 ? (
              <span className="desk__notice-badge">{noticeUnread}</span>
            ) : null}
          </a>
          <a className="desk__notice-link" href="#signal-pnl">
            シグナル仮損益
          </a>
          <a className="desk__notice-link" href="#fixed-pnl">
            固定仮損益
          </a>
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => void refresh()}
          disabled={loading}
        >
          {loading ? "更新中…" : "更新"}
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

      <EntryAlerts
        alerts={entryAlerts}
        onTrade={tradeFromAlert}
        onAnnounce={pushNotice}
      />

      {/*
        Always mount お知らせ → シグナル仮損益 → 固定仮損益 as one visible
        stack (empty states stay on screen; never hide when the 11/30+ filter
        is empty). On phone this must sit directly under いまのシグナル —
        chart + paper previously pushed the pair ~1.5–2 viewports down.
      */}
      <div className="desk__notices-stack">
        <NoticeFeed
          items={notices}
          unread={noticeUnread}
          syncState={noticeSync}
          onMarkAllRead={() => setNotices(markAllNoticesRead(notices))}
          onClear={() => setNotices(clearNotices())}
          onTrade={tradeFromNotice}
        />

        <SignalPnlPanel
          mark={mark}
          notices={feedNotices}
          markSource={markSource}
          remoteFloating={remoteFloating}
        />

        <FixedPnlPanel
          mark={mark}
          notices={notices}
          paper={paper}
          remoteFixed={remoteFixed}
        />
      </div>

      <div className="desk__chart-block">
        <div className="desk__chart-tools">
          <IndicatorToggles value={indicators} onChange={setIndicators} />
        </div>
        <div className="desk__chart-wrap desk__chart-wrap--hero">
          <CandlestickChart bars={chartBars} indicators={indicators} />
        </div>
      </div>

      <section className="desk__panel desk__panel--primary">
        <h2>ペーパー取引</h2>
        {paper ? (
          <PaperTrading
            state={paper}
            mark={mark}
            bars={liveBars}
            onChange={(next) => {
              commitPaper(next);
            }}
          />
        ) : (
          <p className="paper__empty">口座を準備中…</p>
        )}
      </section>

      <PnlTracker
        mark={mark}
        paper={paper}
        markSource={markSource}
        remoteFloating={remoteFloating}
      />

      <PushEnable watcherAt={watcherAt} />

      <CollapsibleSection
        id="desk-meta"
        title="データ詳細"
        summary={`${ohlcvSourceLabel(payload.source)} · ${intervalJa} · ${formatUpdatedAt(updatedAt)}`}
        defaultOpen={false}
        className="desk__fold"
      >
        <p className="desk__freshness-note">
          {feedNote} チャート足は約 {Math.round(DESK_POLL_MS / 1000)}{" "}
          秒ごとに再取得。稼働ルール: {activeRules || "なし"}。
        </p>
        {liveQuote && (
          <p className="desk__meta-line">
            {liveQuote.source === "oanda" ? "OANDA" : "Yahoo"} bid{" "}
            {liveQuote.bid.toFixed(3)} / ask {liveQuote.ask.toFixed(3)}
          </p>
        )}
      </CollapsibleSection>

      <CollapsibleSection
        id="signal-hints"
        title="シグナルヒント"
        summary={
          hints.length === 0
            ? "発火なし"
            : `${hints.length} 件（${hints[0]?.title ?? ""}）`
        }
        defaultOpen={false}
        className="desk__fold"
      >
        <p className="desk__panel-lead">
          BT通過ルールに基づく短文。自動発注はしません。
        </p>
        <SignalHints hints={hints} />
      </CollapsibleSection>

      <CollapsibleSection
        id="auto-analysis"
        title="常時自動分析"
        summary="バックグラウンド評価 · 手動不要"
        defaultOpen={false}
        className="desk__fold"
      >
        <p className="desk__panel-lead">
          通過ルールをシグナルに載せ続けます。ワンショット実行は不要です。
        </p>
        <AutoAnalysis ruleSet={ruleSet} onRuleSetChange={setRuleSet} />
      </CollapsibleSection>
    </div>
  );
}
