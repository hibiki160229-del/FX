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
  fixedPnlSettleMs,
  groupFixedPnlByTokyoDay,
  isTokyoFxClosedDay,
  parseTokyoDayKey,
  summarizeFixedPnl,
  tokyoDayKey,
  tokyoTodayKey,
  tokyoWeekday,
  type FixedPnlDailyTotal,
  type FixedPnlOverviewRow,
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
  /** Mark price at freeze — not used for calendar day. */
  valuedAt?: number;
  /** First sticky freeze time (ms) — calendar settle day. */
  updatedAt?: number;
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

/** Compact signed yen for calendar cells: ＋￥ / −￥ / ￥0 */
function yenSigned(n: number) {
  if (!Number.isFinite(n)) return null;
  const v = Math.round(n);
  const abs = Math.abs(v);
  const body = new Intl.NumberFormat("ja-JP", {
    maximumFractionDigits: 0,
  }).format(abs);
  if (v === 0) return "￥0";
  return v > 0 ? `＋￥${body}` : `−￥${body}`;
}

function monthLabelJa(y: number, m: number) {
  return `${y}年${m}月`;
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

/**
 * History timestamps: primary = 決済 (sticky settle / calendar day),
 * secondary = 通知 when notice receivedAt falls on a different Tokyo day.
 * Stops eye-balling 履歴 vs 日次カレンダー from mixing notice-time with settle-day.
 */
function HistorySettleWhen({ item }: { item: FixedPnlOverviewRow }) {
  const settleMs = fixedPnlSettleMs(item);
  const settleLabel = formatWhen(settleMs);
  const noticeDay = tokyoDayKey(item.when);
  const settleDay = tokyoDayKey(settleMs);
  const crossDay =
    Boolean(noticeDay) && Boolean(settleDay) && noticeDay !== settleDay;

  return (
    <span className="pnl__when-stack">
      <time
        className="pnl__when pnl__when--settle"
        dateTime={new Date(settleMs).toISOString()}
        title="決済日（カレンダー日次合計の基準）"
      >
        決済 {settleLabel}
      </time>
      {crossDay ? (
        <time
          className="pnl__when pnl__when--notice"
          dateTime={new Date(item.when).toISOString()}
          title="お知らせ受信時刻（日次合計には使いません）"
        >
          通知 {formatWhen(item.when)}
        </time>
      ) : null}
    </span>
  );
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
  /** First client-seen freeze time per key — settle day until sticky updatedAt arrives. */
  const liveFreezeAt = useRef<Map<string, number>>(new Map());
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
      updatedAt: number;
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
      const key = `sig:${n.id}`;
      if (!liveFreezeAt.current.has(key)) {
        liveFreezeAt.current.set(key, Date.now());
      }
      items.push({
        key,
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
      updatedAt: liveFreezeAt.current.get(i.key) ?? Date.now(),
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
    // Sticky: stored freeze wins. Live only fills keys not yet frozen so
    // mark ticks / zone re-entry cannot rewrite 合計 or calendar day nets.
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        when: number;
        zone: "tp" | "sl";
        pnl: number;
        kind: "signal" | "position";
        settledAt?: number;
      }
    >();
    for (const r of remoteFixed) {
      // Prefer sticky freeze time; never use mark-price valuedAt as a day key.
      // If updatedAt is missing, leave settledAt unset so overview falls back
      // to when once — merge/save then materializes to stop further flips.
      const settledAt =
        typeof r.updatedAt === "number" &&
        Number.isFinite(r.updatedAt) &&
        r.updatedAt > 0
          ? r.updatedAt
          : undefined;
      map.set(r.key, {
        key: r.key,
        title: r.title,
        when: r.when,
        zone: r.zone,
        pnl: r.pnl,
        kind: r.kind,
        ...(settledAt != null ? { settledAt } : {}),
      });
    }
    for (const i of liveItems) {
      if (map.has(i.key)) continue;
      const settledAt = liveFreezeAt.current.get(i.key);
      map.set(i.key, {
        key: i.key,
        title: i.title,
        when: i.when,
        zone: i.zone as "tp" | "sl",
        pnl: i.pnl,
        kind: "signal",
        ...(settledAt != null ? { settledAt } : {}),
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
      isWeekend: boolean;
    }[] = [];
    for (let i = 0; i < firstWd; i++) {
      cells.push({
        key: `pad-${i}`,
        dayNum: null,
        dayKey: null,
        total: null,
        isToday: false,
        isWeekend: false,
      });
    }
    for (let d = 1; d <= dim; d++) {
      const dayKey = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const closed = isTokyoFxClosedDay(dayKey);
      cells.push({
        key: dayKey,
        dayNum: d,
        dayKey,
        // Sunday blank (FX closed). Saturday still shows nets (Asia morning open).
        total: closed ? null : dailyByDay.get(dayKey) ?? null,
        isToday: dayKey === todayKey,
        isWeekend: closed,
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
        利確圏・損切圏ヒットで円建て固定したお知らせシグナル評価です（一度固定した円は書き換えません。
        参考 {REF_LOTS} lot＝約 {yen(REF_LOTS * LOT_JPY_NOTIONAL)} 想定）。
        2026年11月30日（Asia/Tokyo）以降のシグナルのみ集計します（11/29以前は非表示）。
        日次合計は下のカレンダー（Asia/Tokyo・決済日／日曜休場）。履歴は決済時刻を表示し、通知日と違うときだけ通知も併記（＋
        で開く）。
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
            const netLabel =
              cell.total && cell.total.count > 0
                ? yenSigned(cell.total.net)
                : null;
            const netClass =
              cell.total && cell.total.net > 0
                ? " is-up"
                : cell.total && cell.total.net < 0
                  ? " is-down"
                  : "";
            return (
              <div
                key={cell.key}
                className={`pnl__fixed-calendar-cell${cell.isToday ? " is-today" : ""}${cell.isWeekend ? " is-weekend" : ""}${cell.total ? " has-data" : ""}`}
                role="gridcell"
                aria-label={
                  cell.isWeekend
                    ? `${cell.dayNum}日 休場`
                    : cell.total
                      ? `${cell.dayNum}日 合計 ${yen(cell.total.net)}`
                      : `${cell.dayNum}日`
                }
              >
                <span className="pnl__fixed-calendar-daynum">{cell.dayNum}</span>
                {netLabel ? (
                  <span className={`pnl__fixed-calendar-amt${netClass}`}>
                    {netLabel}
                  </span>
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
              {(
                [
                  {
                    key: "profits",
                    title: "利益",
                    titleClass: "is-up",
                    amountClass: "is-up",
                    rows: fixedOverview.profits,
                  },
                  {
                    key: "losses",
                    title: "損失",
                    titleClass: "is-down",
                    amountClass: "is-down",
                    rows: fixedOverview.losses,
                  },
                  {
                    key: "flat",
                    title: "損益ゼロ",
                    titleClass: "",
                    amountClass: "",
                    rows: fixedOverview.flat,
                  },
                ] as const
              ).map((group) =>
                group.rows.length > 0 ? (
                  <li key={group.key} className="pnl__fixed-group">
                    <h3
                      className={`pnl__fixed-group-title${group.titleClass ? ` ${group.titleClass}` : ""}`}
                    >
                      {group.title}
                    </h3>
                    <ul className="pnl__list">
                      {group.rows.map((item) => (
                        <li key={item.key} className="pnl__row pnl__row--frozen">
                          <div className="pnl__row-top">
                            <span className="pnl__side pnl__side--neutral">
                              シグナル · {zoneLabel(item.zone)}
                            </span>
                            <HistorySettleWhen item={item} />
                          </div>
                          <p className="pnl__row-title">{item.title}</p>
                          <p
                            className={`pnl__amount${group.amountClass ? ` ${group.amountClass}` : ""} pnl__amount--frozen`}
                          >
                            固定仮損益 {yen(item.pnl)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </li>
                ) : null,
              )}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
