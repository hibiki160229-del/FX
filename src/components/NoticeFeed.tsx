"use client";

import type { EntryAlert } from "@/lib/alerts";
import type { SignalNotice } from "@/lib/notices";
import { useMemo } from "react";

type Props = {
  items: SignalNotice[];
  unread: number;
  onMarkAllRead: () => void;
  onClear: () => void;
  onTrade?: (notice: SignalNotice) => void;
};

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
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString("ja-JP");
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

export function NoticeFeed({
  items,
  unread,
  onMarkAllRead,
  onClear,
  onTrade,
}: Props) {
  const list = useMemo(() => items.slice(0, 24), [items]);

  return (
    <section className="notices" id="notices" aria-label="お知らせ">
      <header className="notices__head">
        <div className="notices__title-row">
          <h2 className="notices__title">お知らせ</h2>
          {unread > 0 ? (
            <span className="notices__badge" aria-label={`未読 ${unread} 件`}>
              {unread}
            </span>
          ) : null}
        </div>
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
      </p>

      {list.length === 0 ? (
        <p className="notices__empty">まだお知らせはありません</p>
      ) : (
        <ul className="notices__list">
          {list.map((n) => (
            <li
              key={`${n.id}:${n.receivedAt}`}
              className={`notices__item notices__item--${n.side} ${n.read ? "" : "is-unread"}`}
            >
              <div className="notices__item-top">
                <span className={`notices__side notices__side--${n.side}`}>
                  {n.labelJa}
                </span>
                <time className="notices__when" dateTime={new Date(n.receivedAt).toISOString()}>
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
                    n.side === "long"
                      ? "btn btn--buy btn--sm"
                      : "btn btn--sell btn--sm"
                  }
                  onClick={() => onTrade(n)}
                >
                  {n.labelJa}で発注
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
