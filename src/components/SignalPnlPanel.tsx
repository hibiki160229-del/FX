"use client";

import type { SignalNotice } from "@/lib/notices";
import { LOT_JPY_NOTIONAL } from "@/lib/paper/broker";
import { isUsableMark, zoneAwarePnl } from "@/lib/paper/pnl";
import { useMemo } from "react";

const REF_LOTS = 1;

type Props = {
  mark: number;
  notices: SignalNotice[];
};

function yen(n: number) {
  if (!Number.isFinite(n)) return "—";
  const v = Math.round(n);
  return new Intl.NumberFormat("ja-JP", {
    style: "currency",
    currency: "JPY",
    maximumFractionDigits: 0,
  }).format(v === 0 ? 0 : v);
}

function formatPx(n: number) {
  if (!Number.isFinite(n)) return "—";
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

type LiveRow = {
  n: SignalNotice;
  pnl: number;
  move: number;
};

/**
 * Live (non-frozen) シグナル仮損益 — sits above 固定仮損益 in the notices stack.
 */
export function SignalPnlPanel({ mark, notices }: Props) {
  const markOk = isUsableMark(mark);

  const { liveRows, frozenCount } = useMemo(() => {
    if (!markOk) return { liveRows: [] as LiveRow[], frozenCount: 0 };
    let frozen = 0;
    const live: LiveRow[] = [];
    for (const n of notices.slice(0, 12)) {
      const z = zoneAwarePnl(
        n.side,
        n.entryPrice,
        mark,
        REF_LOTS,
        n.takeProfit,
        n.stopLoss,
      );
      if (z.frozen) {
        frozen += 1;
        continue;
      }
      live.push({ n, pnl: z.pnl, move: z.move });
    }
    return { liveRows: live, frozenCount: frozen };
  }, [notices, mark, markOk]);

  return (
    <section
      className="pnl pnl--signal-near-notices"
      id="signal-pnl"
      aria-label="シグナル仮損益"
    >
      <header className="pnl__head">
        <h2 className="pnl__title">シグナル仮損益</h2>
        <p className="pnl__mark">
          現在値 <strong>{markOk ? formatPx(mark) : "—"}</strong>
        </p>
      </header>
      <p className="pnl__card-lead">
        利確・損切前のシグナル評価のみ（仮想・参考 {REF_LOTS} lot＝約{" "}
        {yen(REF_LOTS * LOT_JPY_NOTIONAL)}{" "}
        想定）。圏内で固定されたものは下の「固定仮損益」へ移します。
      </p>

      {liveRows.length === 0 ? (
        <p className="pnl__empty">
          {!markOk
            ? "現在値の取得待ちです"
            : frozenCount > 0
              ? "圏外のシグナルはありません（固定分は下の一覧へ）"
              : "まだ評価できるシグナルがありません"}
        </p>
      ) : (
        <ul className="pnl__list">
          {liveRows.map(({ n, pnl, move }) => (
            <li
              key={`${n.id}:${n.receivedAt}`}
              className={`pnl__row pnl__row--${n.side}`}
            >
              <div className="pnl__row-top">
                <span className={`pnl__side pnl__side--${n.side}`}>
                  {n.labelJa}
                </span>
                <time className="pnl__when">{formatWhen(n.receivedAt)}</time>
              </div>
              <p className="pnl__row-title">{n.title}</p>
              <p className="pnl__meta">
                仮エントリー {formatPx(n.entryPrice)} → 現在 {formatPx(mark)}（
                {move >= 0 ? "+" : ""}
                {move.toFixed(3)}）
              </p>
              <p className="pnl__levels">
                利確 {formatPx(n.takeProfit)} / 損切 {formatPx(n.stopLoss)}
              </p>
              <p className={`pnl__amount ${pnl >= 0 ? "is-up" : "is-down"}`}>
                仮損益 {yen(pnl)}
                <span className="pnl__amount-note"> / {REF_LOTS} lot</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
