"use client";

import type { EntryAlert } from "@/lib/alerts";
import {
  filterNoticesFromCutoff,
  filterNoticesRecent,
  type SignalNotice,
} from "@/lib/notices";
import { useEffect, useId, useMemo, useState } from "react";

type Props = {
  items: SignalNotice[];
  unread: number;
  /** Cross-device sync health (PC↔phone via /api/signals/recent). */
  syncState?: "idle" | "ok" | "auth" | "error";
  onMarkAllRead: () => void;
  onClear: () => void;
  onTrade?: (notice: SignalNotice) => void;
};

const FEED_CAP = 24;

function formatPx(n: number) {
  return n.toFixed(3);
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

/** Map a notice back to a minimal EntryAlert shape for trade handlers. */
export function noticeAsAlert(n: SignalNotice): EntryAlert {
  return {
    id: n.id,
    side: n.side,
    labelJa: n.labelJa,
    title: n.title,
    reasons: n.reasons,
    signalIds: [],
    strength: n.strength,
    entryPrice: n.entryPrice,
    takeProfit: n.takeProfit,
    stopLoss: n.stopLoss,
    risk: Math.abs(n.entryPrice - n.stopLoss),
    rewardR: n.rewardR,
    atr: null,
    method: "pct",
    at: n.at,
  };
}

function NoticeRow({
  n,
  onTrade,
}: {
  n: SignalNotice;
  onTrade?: (notice: SignalNotice) => void;
}) {
  return (
    <li
      className={`notices__item notices__item--${n.side} ${n.read ? "" : "is-unread"}`}
    >
      <div className="notices__item-top">
        <span className={`notices__side notices__side--${n.side}`}>
          {n.labelJa}
        </span>
        <time
          className="notices__when"
          dateTime={new Date(n.receivedAt).toISOString()}
        >
          {formatWhen(n.receivedAt)}
        </time>
      </div>
      <p className="notices__item-title">{n.title}</p>
      <p className="notices__levels">
        入 {formatPx(n.entryPrice)}
        {" · "}
        利確 <span className="is-up">{formatPx(n.takeProfit)}</span>
        {" · "}
        損切 <span className="is-down">{formatPx(n.stopLoss)}</span>
        {" · "}
        {n.rewardR}R
      </p>
      {onTrade ? (
        <button
          type="button"
          className={
            n.side === "long" ? "btn btn--buy btn--sm" : "btn btn--sell btn--sm"
          }
          onClick={() => onTrade(n)}
        >
          {n.labelJa}で発注
        </button>
      ) : null}
    </li>
  );
}

/**
 * Always mounts the お知らせ shell. Collapsed: last 1 hour only.
 * ＋ expands full history from 2026-11-30 00:00 Asia/Tokyo onward.
 */
export function NoticeFeed({
  items,
  unread,
  syncState = "idle",
  onMarkAllRead,
  onClear,
  onTrade,
}: Props) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const historyPanelId = useId();

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const all = useMemo(
    () => filterNoticesFromCutoff(items).slice(0, FEED_CAP),
    [items],
  );
  const recent = useMemo(
    () => filterNoticesRecent(items, nowMs).slice(0, FEED_CAP),
    [items, nowMs],
  );
  const list = historyOpen ? all : recent;
  const olderCount = Math.max(0, all.length - recent.length);
  const historySummary =
    all.length === 0
      ? "履歴なし"
      : olderCount > 0
        ? `直近1時間 ${recent.length} 件 · 履歴 +${olderCount}`
        : `直近1時間 ${recent.length} 件`;

  return (
    <section
      className={`notices${historyOpen ? " is-history-open" : ""}`}
      id="notices"
      aria-label="お知らせ"
    >
      <header className="notices__head notices__head--with-toggle">
        <div className="notices__title-row">
          <h2 className="notices__title">お知らせ</h2>
          {unread > 0 ? (
            <span className="notices__badge" aria-label={`未読 ${unread} 件`}>
              {unread}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          className="notices__history-toggle"
          aria-expanded={historyOpen}
          aria-controls={historyPanelId}
          onClick={() => setHistoryOpen((v) => !v)}
        >
          <span className="notices__history-toggle-label">
            {historyOpen ? "履歴を閉じる" : "履歴一覧"}
          </span>
          {!historyOpen ? (
            <span className="notices__history-toggle-peek">{historySummary}</span>
          ) : null}
          <span className="notices__history-toggle-mark" aria-hidden>
            {historyOpen ? "−" : "＋"}
          </span>
        </button>
        <div className="notices__actions">
          {unread > 0 ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={onMarkAllRead}
            >
              すべて既読
            </button>
          ) : null}
          {items.length > 0 ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={onClear}
            >
              クリア
            </button>
          ) : null}
        </div>
      </header>

      <p className="notices__lead">
        買い・売りシグナル（エントリー／利確／損切）が届くたびにここに残ります。
        既定は直近1時間のみ。＋で 2026年11月30日（Asia/Tokyo）以降の履歴を開きます。
        PCとスマホで共有されます。
      </p>

      {syncState === "auth" ? (
        <p className="notices__sync notices__sync--warn" role="status">
          ログインセッションが切れているため共有できません。同じ Cursor
          アカウントで開き直してください。
        </p>
      ) : null}
      {syncState === "error" ? (
        <p className="notices__sync notices__sync--warn" role="status">
          サーバー同期に失敗しました。通信を確認して画面を再読み込みしてください。
        </p>
      ) : null}

      <div id={historyPanelId} className="notices__feed">
        {list.length === 0 ? (
          <p className="notices__empty">
            {historyOpen
              ? items.length > 0
                ? "11/30以降のお知らせはまだありません"
                : syncState === "ok"
                  ? "まだお知らせはありません（サーバー同期済み）"
                  : "まだお知らせはありません"
              : all.length > 0
                ? "直近1時間のお知らせはありません（＋で履歴）"
                : items.length > 0
                  ? "11/30以降のお知らせはまだありません"
                  : syncState === "ok"
                    ? "まだお知らせはありません（サーバー同期済み）"
                    : "まだお知らせはありません"}
          </p>
        ) : (
          <ul className="notices__list">
            {list.map((n) => (
              <NoticeRow key={`${n.id}:${n.receivedAt}`} n={n} onTrade={onTrade} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
