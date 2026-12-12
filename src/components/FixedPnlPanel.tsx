"use client";

import { fetchApiJson } from "@/lib/client/api-json";
import {
  FIXED_PNL_FROM_MS,
  isOnOrAfterNoticeCutoff,
  type SignalNotice,
} from "@/lib/notices";
import { LOT_JPY_NOTIONAL } from "@/lib/paper/broker";
import { isUsableMark, zoneAwarePnl, type LevelZone } from "@/lib/paper/pnl";
import {
  fixedOverviewConsistent,
  groupFixedPnlByTokyoDay,
  parseTokyoDayKey,
  summarizeFixedPnl,
  tokyoTodayKey,
  type FixedPnlDailyTotal,
} from "@/lib/pnl/fixed-overview";
import {
  loadFixedPnlLocal,
  mergeFixedPnlRows,
  saveFixedPnlLocal,
} from "@/lib/pnl/fixed-storage";
import { useEffect, useId, useMemo, useRef, useState } from "react";

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const;

const REF_LOTS = 1;

export { FIXED_PNL_FROM_MS };

export type FixedPnlRemoteRow = {
  key: string;
  title: string;
  when: number;
  zone: "tp" | "sl";
  pnl: number;
  kind: "signal" | "position";
};

type Props = {
  mark: number;
  notices: SignalNotice[];
  /** Server snapshots so phone shows 額 even before local freeze recompute. */
  remoteFixed?: FixedPnlRemoteRow[];
  /** Server wipe epoch — live freezes before this stay out of 固定仮損益. */
  wipeEpoch?: number;
};

function yen(n: number) {
  if (!Number.isFinite(n)) return "—";
  const v = Math.round(n);
  // Explicit ￥ — avoids rare mobile Intl currency glyph blanks
  const abs = Math.abs(v);
  const body = new Intl.NumberFormat("ja-JP", {
    maximumFractionDigits: 0,
  }).format(abs);
  if (v < 0) return `−￥${body}`;
  return `￥${body}`;
}

/** Compact signed yen for calendar cells: ＋￥ / −￥ */
function yenSigned(n: number) {
  if (!Number.isFinite(n) || n === 0) return null;
  const v = Math.round(n);
  const abs = Math.abs(v);
  const body = new Intl.NumberFormat("ja-JP", {
    maximumFractionDigits: 0,
  }).format(abs);
  return v > 0 ? `＋￥${body}` : `−￥${body}`;
}

function monthLabelJa(y: number, m: number) {
  return `${y}年${m}月`;
}

/** Weekday 0=Sun … 6=Sat for a Tokyo calendar Y-M-D (local noon UTC+9). */
function tokyoWeekday(y: number, m: number, d: number): number {
  // Asia/Tokyo has no DST; noon JST = 03:00 UTC same calendar day.
  const utc = Date.UTC(y, m - 1, d, 3, 0, 0);
  return new Date(utc).getUTCDay();
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + delta;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

function formatWhen(ms: number) {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Tokyo",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  }
}

function zoneLabel(zone: LevelZone) {
  if (zone === "tp") return "利確圏";
  if (zone === "sl") return "損切圏";
  return null;
}

type FixedItem = {
  key: string;
  title: string;
  when: number;
  zone: LevelZone;
  pnl: number;
  kind: "signal";
  side: "long" | "short";
  valuedAt: number;
};

/**
 * Always mounts the 固定仮損益 shell under シグナル仮損益.
 * Summary stays visible; history 一覧 expands via ＋.
 * Live freeze from notices + shared server snapshots (cross-device 額).
 * Notice-side only — paper 建玉 rows are ignored to avoid double-count.
 * Yen are integer @ LOT_JPY_NOTIONAL so 利益+損失件数/円 === 合計.
 */
export function FixedPnlPanel({
  mark,
  notices,
  remoteFixed = [],
  wipeEpoch = 0,
}: Props) {
  const markOk = isUsableMark(mark);
  const lastPublish = useRef("");
  const lastPublishAt = useRef(0);
  const pendingPayload = useRef<
    {
      key: string;
      title: string;
      when: number;
      zone: "tp" | "sl";
      pnl: number;
      kind: "signal";
      side: "long" | "short";
      valuedAt: number;
    }[] | null
  >(null);
  const pendingTimer = useRef<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyPanelId = useId();
  const calendarId = useId();
  const [viewMonth, setViewMonth] = useState<{ y: number; m: number } | null>(
    null,
  );

  const fromMs = Math.max(FIXED_PNL_FROM_MS, wipeEpoch || 0);

  const liveItems = useMemo(() => {
    const items: FixedItem[] = [];
    if (!markOk) return items;

    for (const n of notices) {
      if (!isOnOrAfterNoticeCutoff(n.receivedAt)) continue;
      if (n.receivedAt < fromMs) continue;
      const z = zoneAwarePnl(
        n.side,
        n.entryPrice,
        mark,
        REF_LOTS,
        n.takeProfit,
        n.stopLoss,
      );
      if (!z.frozen || (z.zone !== "tp" && z.zone !== "sl")) continue;
      items.push({
        key: `sig:${n.id}`,
        title: n.title,
        when: n.receivedAt,
        zone: z.zone,
        pnl: z.pnl,
        kind: "signal",
        side: n.side,
        valuedAt: z.valuedAt,
      });
    }

    return items;
  }, [notices, mark, markOk, fromMs]);

  // Publish live freezes so the other device (phone) can show 額.
  // Throttle to ≤1 POST / 5s — mark ticks would otherwise POST every poll.
  useEffect(() => {
    if (liveItems.length === 0) return;
    const payload = liveItems.map((i) => ({
      key: i.key,
      title: i.title,
      when: i.when,
      zone: i.zone as "tp" | "sl",
      pnl: i.pnl,
      kind: i.kind,
      side: i.side,
      valuedAt: i.valuedAt,
    }));
    const sig = JSON.stringify(payload);
    if (sig === lastPublish.current) return;

    const flush = () => {
      const items = pendingPayload.current;
      pendingPayload.current = null;
      pendingTimer.current = null;
      if (!items) return;
      const nextSig = JSON.stringify(items);
      if (nextSig === lastPublish.current) return;
      lastPublish.current = nextSig;
      lastPublishAt.current = Date.now();
      // Mirror to device cache so a later Postgres wipe can catch-up restore.
      saveFixedPnlLocal(mergeFixedPnlRows(loadFixedPnlLocal(), items));
      void fetchApiJson("/api/pnl/fixed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
    };

    pendingPayload.current = payload;
    const elapsed = Date.now() - lastPublishAt.current;
    if (elapsed >= 5_000) {
      if (pendingTimer.current) {
        window.clearTimeout(pendingTimer.current);
        pendingTimer.current = null;
      }
      flush();
      return;
    }
    if (pendingTimer.current) return;
    pendingTimer.current = window.setTimeout(flush, 5_000 - elapsed);
  }, [liveItems]);

  useEffect(() => {
    return () => {
      if (pendingTimer.current) window.clearTimeout(pendingTimer.current);
    };
  }, []);

  const fixedOverview = useMemo(() => {
    // Live freeze wins on key collision (fresher mark on this device).
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        when: number;
        zone: "tp" | "sl";
        pnl: number;
        kind: "signal" | "position";
      }
    >();
    for (const r of remoteFixed) {
      map.set(r.key, {
        key: r.key,
        title: r.title,
        when: r.when,
        zone: r.zone,
        pnl: r.pnl,
        kind: r.kind,
      });
    }
    for (const i of liveItems) {
      map.set(i.key, {
        key: i.key,
        title: i.title,
        when: i.when,
        zone: i.zone as "tp" | "sl",
        pnl: i.pnl,
        kind: "signal",
      });
    }
    const merged = summarizeFixedPnl([...map.values()], { fromMs });
    if (
      process.env.NODE_ENV !== "production" &&
      !fixedOverviewConsistent(merged)
    ) {
      console.warn("fixedOverview invariant broken", merged);
    }
    return merged;
  }, [liveItems, remoteFixed, fromMs]);

  const dailyTotals = useMemo(
    () => groupFixedPnlByTokyoDay(fixedOverview.items),
    [fixedOverview.items],
  );

  const dailyByDay = useMemo(() => {
    const map = new Map<string, FixedPnlDailyTotal>();
    for (const d of dailyTotals) map.set(d.day, d);
    return map;
  }, [dailyTotals]);

  const todayKey = tokyoTodayKey();

  // Default month: latest activity, else Tokyo today.
  const defaultMonth = useMemo(() => {
    if (dailyTotals.length > 0) {
      const last = dailyTotals[dailyTotals.length - 1];
      const p = parseTokyoDayKey(last.day);
      if (p) return { y: p.y, m: p.m };
    }
    const today = parseTokyoDayKey(todayKey);
    if (today) return { y: today.y, m: today.m };
    return { y: 2026, m: 11 };
  }, [dailyTotals, todayKey]);

  const activeMonth = viewMonth ?? defaultMonth;

  const calendarCells = useMemo(() => {
    const { y, m } = activeMonth;
    const dim = daysInMonth(y, m);
    const firstWd = tokyoWeekday(y, m, 1);
    const cells: {
      key: string;
      dayNum: number | null;
      dayKey: string | null;
      total: FixedPnlDailyTotal | null;
      isToday: boolean;
    }[] = [];
    for (let i = 0; i < firstWd; i++) {
      cells.push({
        key: `pad-${i}`,
        dayNum: null,
        dayKey: null,
        total: null,
        isToday: false,
      });
    }
    for (let d = 1; d <= dim; d++) {
      const dayKey = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({
        key: dayKey,
        dayNum: d,
        dayKey,
        total: dailyByDay.get(dayKey) ?? null,
        isToday: dayKey === todayKey,
      });
    }
    return cells;
  }, [activeMonth, dailyByDay, todayKey]);

  const historySummary =
    fixedOverview.items.length === 0
      ? "履歴なし"
      : `${fixedOverview.items.length} 件 · 合計 ${yen(fixedOverview.total)}`;

  return (
    <section
      className={`pnl pnl--fixed-near-notices${historyOpen ? " is-history-open" : ""}`}
      id="fixed-pnl"
      aria-label="固定仮損益"
    >
      <header className="pnl__head pnl__head--with-toggle">
        <h2 className="pnl__title">固定仮損益</h2>
        <button
          type="button"
          className="pnl__history-toggle"
          aria-expanded={historyOpen}
          aria-controls={historyPanelId}
          onClick={() => setHistoryOpen((v) => !v)}
        >
          <span className="pnl__history-toggle-label">
            {historyOpen ? "履歴を閉じる" : "履歴一覧"}
          </span>
          {!historyOpen ? (
            <span className="pnl__history-toggle-peek">{historySummary}</span>
          ) : null}
          <span className="pnl__history-toggle-mark" aria-hidden>
            {historyOpen ? "−" : "＋"}
          </span>
        </button>
      </header>
      <p className="pnl__card-lead">
        利確圏・損切圏ヒットで円建て固定したお知らせシグナル評価です（これ以上の値動きは反映しません。
        参考 {REF_LOTS} lot＝約 {yen(REF_LOTS * LOT_JPY_NOTIONAL)} 想定）。
        2026年11月30日（Asia/Tokyo）以降のシグナルのみ集計します（11/29以前は非表示）。
        日次合計は下のカレンダー（Asia/Tokyo）、履歴は ＋ で開きます。
      </p>

      <div className="pnl__fixed-summary" role="group" aria-label="固定仮損益サマリー">
        <div className="pnl__fixed-stat">
          <span className="pnl__fixed-stat-label">利益</span>
          <strong className="pnl__fixed-stat-value is-up">
            {yen(fixedOverview.profitSum)}
          </strong>
          <span className="pnl__fixed-stat-count">
            {fixedOverview.profits.length} 件
          </span>
        </div>
        <div className="pnl__fixed-stat">
          <span className="pnl__fixed-stat-label">損失</span>
          <strong className="pnl__fixed-stat-value is-down">
            {yen(fixedOverview.lossSum)}
          </strong>
          <span className="pnl__fixed-stat-count">
            {fixedOverview.losses.length} 件
          </span>
        </div>
        <div className="pnl__fixed-stat pnl__fixed-stat--total">
          <span className="pnl__fixed-stat-label">合計</span>
          <strong
            className={`pnl__fixed-stat-value ${fixedOverview.total >= 0 ? "is-up" : "is-down"}`}
          >
            {yen(fixedOverview.total)}
          </strong>
          <span className="pnl__fixed-stat-count">
            {fixedOverview.items.length} 件
          </span>
        </div>
      </div>

      <div
        className="pnl__fixed-calendar"
        role="region"
        aria-labelledby={calendarId}
      >
        <div className="pnl__fixed-calendar-head">
          <h3 id={calendarId} className="pnl__fixed-calendar-title">
            日次合計
            <span className="pnl__fixed-calendar-tz">Asia/Tokyo</span>
          </h3>
          <div className="pnl__fixed-calendar-nav">
            <button
              type="button"
              className="pnl__fixed-calendar-nav-btn"
              aria-label="前の月"
              onClick={() =>
                setViewMonth(shiftMonth(activeMonth.y, activeMonth.m, -1))
              }
            >
              ‹
            </button>
            <span className="pnl__fixed-calendar-month">
              {monthLabelJa(activeMonth.y, activeMonth.m)}
            </span>
            <button
              type="button"
              className="pnl__fixed-calendar-nav-btn"
              aria-label="次の月"
              onClick={() =>
                setViewMonth(shiftMonth(activeMonth.y, activeMonth.m, 1))
              }
            >
              ›
            </button>
          </div>
        </div>
        <div className="pnl__fixed-calendar-grid" role="grid" aria-label="固定仮損益カレンダー">
          {WEEKDAY_LABELS.map((w) => (
            <div key={w} className="pnl__fixed-calendar-wd" role="columnheader">
              {w}
            </div>
          ))}
          {calendarCells.map((cell) => {
            if (cell.dayNum == null) {
              return (
                <div
                  key={cell.key}
                  className="pnl__fixed-calendar-cell is-pad"
                  role="gridcell"
                  aria-hidden
                />
              );
            }
            const profitLabel =
              cell.total && cell.total.profitSum > 0
                ? yenSigned(cell.total.profitSum)
                : null;
            const lossLabel =
              cell.total && cell.total.lossSum < 0
                ? yenSigned(cell.total.lossSum)
                : null;
            const netOnly =
              cell.total &&
              !profitLabel &&
              !lossLabel &&
              cell.total.net === 0 &&
              cell.total.count > 0;
            return (
              <div
                key={cell.key}
                className={`pnl__fixed-calendar-cell${cell.isToday ? " is-today" : ""}${cell.total ? " has-data" : ""}`}
                role="gridcell"
                aria-label={
                  cell.total
                    ? `${cell.dayNum}日 利益 ${yen(cell.total.profitSum)} 損失 ${yen(cell.total.lossSum)} 合計 ${yen(cell.total.net)}`
                    : `${cell.dayNum}日`
                }
              >
                <span className="pnl__fixed-calendar-daynum">{cell.dayNum}</span>
                {profitLabel ? (
                  <span className="pnl__fixed-calendar-amt is-up">
                    {profitLabel}
                  </span>
                ) : null}
                {lossLabel ? (
                  <span className="pnl__fixed-calendar-amt is-down">
                    {lossLabel}
                  </span>
                ) : null}
                {netOnly ? (
                  <span className="pnl__fixed-calendar-amt">￥0</span>
                ) : null}
              </div>
            );
          })}
        </div>
        {dailyTotals.length === 0 ? (
          <p className="pnl__fixed-calendar-empty">
            日次の固定はまだありません
          </p>
        ) : null}
      </div>

      {historyOpen ? (
        <div id={historyPanelId} className="pnl__fixed-history">
          {fixedOverview.items.length === 0 ? (
            <p className="pnl__empty">
              {markOk || remoteFixed.length > 0
                ? "圏内固定中のシグナルはありません（11/30以降）"
                : "現在値の取得待ちです"}
            </p>
          ) : (
            <ul className="pnl__fixed-list">
              {fixedOverview.profits.length > 0 ? (
                <li className="pnl__fixed-group">
                  <h3 className="pnl__fixed-group-title is-up">利益</h3>
                  <ul className="pnl__list">
                    {fixedOverview.profits.map((item) => (
                      <li key={item.key} className="pnl__row pnl__row--frozen">
                        <div className="pnl__row-top">
                          <span className="pnl__side pnl__side--neutral">
                            シグナル · {zoneLabel(item.zone)}
                          </span>
                          <time className="pnl__when">
                            {formatWhen(item.when)}
                          </time>
                        </div>
                        <p className="pnl__row-title">{item.title}</p>
                        <p className="pnl__amount is-up pnl__amount--frozen">
                          固定仮損益 {yen(item.pnl)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : null}
              {fixedOverview.losses.length > 0 ? (
                <li className="pnl__fixed-group">
                  <h3 className="pnl__fixed-group-title is-down">損失</h3>
                  <ul className="pnl__list">
                    {fixedOverview.losses.map((item) => (
                      <li key={item.key} className="pnl__row pnl__row--frozen">
                        <div className="pnl__row-top">
                          <span className="pnl__side pnl__side--neutral">
                            シグナル · {zoneLabel(item.zone)}
                          </span>
                          <time className="pnl__when">
                            {formatWhen(item.when)}
                          </time>
                        </div>
                        <p className="pnl__row-title">{item.title}</p>
                        <p className="pnl__amount is-down pnl__amount--frozen">
                          固定仮損益 {yen(item.pnl)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : null}
              {fixedOverview.flat.length > 0 ? (
                <li className="pnl__fixed-group">
                  <h3 className="pnl__fixed-group-title">損益ゼロ</h3>
                  <ul className="pnl__list">
                    {fixedOverview.flat.map((item) => (
                      <li key={item.key} className="pnl__row pnl__row--frozen">
                        <div className="pnl__row-top">
                          <span className="pnl__side pnl__side--neutral">
                            シグナル · {zoneLabel(item.zone)}
                          </span>
                          <time className="pnl__when">
                            {formatWhen(item.when)}
                          </time>
                        </div>
                        <p className="pnl__row-title">{item.title}</p>
                        <p className="pnl__amount pnl__amount--frozen">
                          固定仮損益 {yen(item.pnl)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : null}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
