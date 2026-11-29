"use client";

import type { SignalNotice } from "@/lib/notices";
import { LOT_JPY_NOTIONAL, realizedPnl } from "@/lib/paper/broker";
import {
  favorableMove,
  levelZone,
  pricePnlJpy,
} from "@/lib/paper/pnl";
import type { PaperState, TradeLogEntry } from "@/lib/types";
import { useMemo } from "react";

const REF_LOTS = 1;

type Props = {
  mark: number;
  notices: SignalNotice[];
  paper: PaperState | null;
};

function yen(n: number) {
  return new Intl.NumberFormat("ja-JP", {
    style: "currency",
    currency: "JPY",
    maximumFractionDigits: 0,
  }).format(n);
}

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

function zoneLabel(zone: ReturnType<typeof levelZone>) {
  if (zone === "tp") return "利確圏";
  if (zone === "sl") return "損切圏";
  return null;
}

function closedTrades(history: TradeLogEntry[]) {
  return history.filter((t) => t.pnl !== 0);
}

export function PnlTracker({ mark, notices, paper }: Props) {
  const signalRows = useMemo(() => {
    if (!Number.isFinite(mark) || mark <= 0) return [];
    return notices.slice(0, 12).map((n) => {
      const pnl = pricePnlJpy(n.side, n.entryPrice, mark, REF_LOTS);
      const move = favorableMove(n.side, n.entryPrice, mark);
      const zone = levelZone(n.side, mark, n.takeProfit, n.stopLoss);
      return { n, pnl, move, zone };
    });
  }, [notices, mark]);

  const positions = paper?.positions ?? [];
  const closed = paper ? closedTrades(paper.history) : [];
  const totalRealized = paper ? realizedPnl(paper.history) : 0;
  const openUpnl = useMemo(() => {
    if (!paper || !Number.isFinite(mark)) return 0;
    return paper.positions.reduce((sum, p) => {
      return sum + pricePnlJpy(p.side, p.entryPrice, mark, p.lots);
    }, 0);
  }, [paper, mark]);

  return (
    <section className="pnl" id="pnl-tracker" aria-label="損益">
      <header className="pnl__head">
        <h2 className="pnl__title">損益</h2>
        <p className="pnl__mark">
          現在値 <strong>{Number.isFinite(mark) ? formatPx(mark) : "—"}</strong>
        </p>
      </header>
      <p className="pnl__lead">
        お知らせのシグナルでその時点のエントリーなら今いくらだったか、保有中の含み損益、決済後の実現損益をまとめて表示します（仮想・参考{" "}
        {REF_LOTS} lot＝約 {yen(REF_LOTS * LOT_JPY_NOTIONAL)} 想定）。
      </p>

      <div className="pnl__grid">
        <div className="pnl__card">
          <h3 className="pnl__card-title">シグナル仮損益</h3>
          <p className="pnl__card-lead">
            利確・損切前でも、届いたシグナルで入っていた場合の現在評価です。
          </p>
          {signalRows.length === 0 ? (
            <p className="pnl__empty">まだ評価できるシグナルがありません</p>
          ) : (
            <ul className="pnl__list">
              {signalRows.map(({ n, pnl, move, zone }) => (
                <li
                  key={`${n.id}:${n.receivedAt}`}
                  className={`pnl__row pnl__row--${n.side}`}
                >
                  <div className="pnl__row-top">
                    <span className={`pnl__side pnl__side--${n.side}`}>
                      {n.labelJa}
                    </span>
                    <time className="pnl__when">
                      {formatWhen(n.receivedAt)}
                    </time>
                  </div>
                  <p className="pnl__row-title">{n.title}</p>
                  <p className="pnl__meta">
                    仮エントリー {formatPx(n.entryPrice)} → 現在{" "}
                    {formatPx(mark)}（{move >= 0 ? "+" : ""}
                    {move.toFixed(3)}）
                  </p>
                  <p className="pnl__levels">
                    利確 {formatPx(n.takeProfit)} / 損切 {formatPx(n.stopLoss)}
                    {zoneLabel(zone) ? (
                      <span
                        className={
                          zone === "tp"
                            ? "pnl__zone is-up"
                            : "pnl__zone is-down"
                        }
                      >
                        {" "}
                        {zoneLabel(zone)}
                      </span>
                    ) : null}
                  </p>
                  <p
                    className={`pnl__amount ${pnl >= 0 ? "is-up" : "is-down"}`}
                  >
                    仮損益 {yen(pnl)}
                    <span className="pnl__amount-note"> / {REF_LOTS} lot</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="pnl__card pnl__card--wide">
          <h3 className="pnl__card-title">保有中の含み損益（建玉ごと）</h3>
          <p className="pnl__card-lead">
            複数あるときは1件ずつ分けて表示します。利確・損切前でも、建玉ごとの現在評価です。
          </p>
          <p
            className={`pnl__total ${openUpnl >= 0 ? "is-up" : "is-down"}`}
          >
            合計 {yen(openUpnl)}
            {positions.length > 0 ? (
              <span className="pnl__total-note">
                {" "}
                · {positions.length} 建玉
              </span>
            ) : null}
          </p>
          {positions.length === 0 ? (
            <p className="pnl__empty">建玉はありません</p>
          ) : (
            <ul className="pnl__tickets">
              {positions.map((p, idx) => {
                const pnl = pricePnlJpy(p.side, p.entryPrice, mark, p.lots);
                const move = favorableMove(p.side, p.entryPrice, mark);
                const zone = levelZone(
                  p.side,
                  mark,
                  p.takeProfit,
                  p.stopLoss,
                );
                const sideKey = p.side === "buy" ? "long" : "short";
                return (
                  <li
                    key={p.id}
                    className={`pnl__ticket pnl__ticket--${sideKey}`}
                  >
                    <div className="pnl__ticket-head">
                      <span className="pnl__ticket-idx">#{idx + 1}</span>
                      <span className={`pnl__side pnl__side--${sideKey}`}>
                        {p.side === "buy" ? "買い" : "売り"} {p.lots} lot
                      </span>
                      <time className="pnl__when">
                        {formatWhen(p.openedAt)}
                      </time>
                    </div>
                    {p.note ? <p className="pnl__row-title">{p.note}</p> : null}
                    <dl className="pnl__ticket-stats">
                      <div>
                        <dt>建値</dt>
                        <dd>{formatPx(p.entryPrice)}</dd>
                      </div>
                      <div>
                        <dt>現在</dt>
                        <dd>{formatPx(mark)}</dd>
                      </div>
                      <div>
                        <dt>値幅</dt>
                        <dd className={move >= 0 ? "is-up" : "is-down"}>
                          {move >= 0 ? "+" : ""}
                          {move.toFixed(3)}
                        </dd>
                      </div>
                    </dl>
                    {(p.takeProfit != null || p.stopLoss != null) && (
                      <p className="pnl__levels">
                        利確{" "}
                        {p.takeProfit != null ? formatPx(p.takeProfit) : "—"}
                        {" / "}
                        損切{" "}
                        {p.stopLoss != null ? formatPx(p.stopLoss) : "—"}
                        {zoneLabel(zone) ? (
                          <span
                            className={
                              zone === "tp"
                                ? "pnl__zone is-up"
                                : "pnl__zone is-down"
                            }
                          >
                            {" "}
                            {zoneLabel(zone)}
                          </span>
                        ) : null}
                      </p>
                    )}
                    <p
                      className={`pnl__amount pnl__amount--ticket ${pnl >= 0 ? "is-up" : "is-down"}`}
                    >
                      この建玉の損益 {yen(pnl)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="pnl__card pnl__card--wide">
          <h3 className="pnl__card-title">決済後の実現損益</h3>
          <p className="pnl__card-lead">
            決済・利確・損切が確定したあとの結果です。
          </p>
          <p
            className={`pnl__total ${totalRealized >= 0 ? "is-up" : "is-down"}`}
          >
            累計 {yen(totalRealized)}
          </p>
          {closed.length === 0 ? (
            <p className="pnl__empty">まだ決済はありません</p>
          ) : (
            <ul className="pnl__list">
              {closed.slice(0, 16).map((t) => (
                <li key={t.id} className="pnl__row">
                  <div className="pnl__row-top">
                    <span className="pnl__side pnl__side--neutral">
                      {t.note || "決済"}
                    </span>
                    <time className="pnl__when">{formatWhen(t.at)}</time>
                  </div>
                  <p className="pnl__meta">
                    {t.lots} lot @ {formatPx(t.price)}
                  </p>
                  <p
                    className={`pnl__amount ${t.pnl >= 0 ? "is-up" : "is-down"}`}
                  >
                    実現損益 {yen(t.pnl)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
