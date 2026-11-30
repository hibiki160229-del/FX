"use client";

import type { SignalNotice } from "@/lib/notices";
import { LOT_JPY_NOTIONAL, realizedPnl } from "@/lib/paper/broker";
import { zoneAwarePnl, type LevelZone } from "@/lib/paper/pnl";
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

function zoneLabel(zone: LevelZone) {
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
      const z = zoneAwarePnl(
        n.side,
        n.entryPrice,
        mark,
        REF_LOTS,
        n.takeProfit,
        n.stopLoss,
      );
      return { n, ...z };
    });
  }, [notices, mark]);

  const positions = paper?.positions ?? [];
  const closed = paper ? closedTrades(paper.history) : [];
  const totalRealized = paper ? realizedPnl(paper.history) : 0;

  const positionRows = useMemo(() => {
    if (!paper || !Number.isFinite(mark)) return [];
    return paper.positions.map((p) =>
      zoneAwarePnl(
        p.side,
        p.entryPrice,
        mark,
        p.lots,
        p.takeProfit,
        p.stopLoss,
      ),
    );
  }, [paper, mark]);

  const openUpnl = useMemo(
    () => positionRows.reduce((sum, r) => sum + r.pnl, 0),
    [positionRows],
  );
  const anyFrozen = positionRows.some((r) => r.frozen);
  const frozenCount = positionRows.filter((r) => r.frozen).length;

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
        {REF_LOTS} lot＝約 {yen(REF_LOTS * LOT_JPY_NOTIONAL)} 想定）。利確圏・損切圏に入ると仮損益は水準ヒット時点の金額で固定されます。
      </p>

      <div className="pnl__grid">
        <div className="pnl__card">
          <h3 className="pnl__card-title">シグナル仮損益</h3>
          <p className="pnl__card-lead">
            利確・損切前でも、届いたシグナルで入っていた場合の現在評価です。圏内では利確／損切水準の円建て損益で固定します。
          </p>
          {signalRows.length === 0 ? (
            <p className="pnl__empty">まだ評価できるシグナルがありません</p>
          ) : (
            <ul className="pnl__list">
              {signalRows.map(({ n, pnl, move, zone, frozen, valuedAt }) => (
                <li
                  key={`${n.id}:${n.receivedAt}`}
                  className={`pnl__row pnl__row--${n.side}${frozen ? " pnl__row--frozen" : ""}`}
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
                    仮エントリー {formatPx(n.entryPrice)} →{" "}
                    {frozen ? (
                      <>
                        固定 {formatPx(valuedAt)}（{move >= 0 ? "+" : ""}
                        {move.toFixed(3)}）
                      </>
                    ) : (
                      <>
                        現在 {formatPx(mark)}（{move >= 0 ? "+" : ""}
                        {move.toFixed(3)}）
                      </>
                    )}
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
                        {frozen ? "・固定" : ""}
                      </span>
                    ) : null}
                  </p>
                  <p
                    className={`pnl__amount ${pnl >= 0 ? "is-up" : "is-down"}${frozen ? " pnl__amount--frozen" : ""}`}
                  >
                    {frozen ? "固定仮損益" : "仮損益"} {yen(pnl)}
                    <span className="pnl__amount-note"> / {REF_LOTS} lot</span>
                  </p>
                  {frozen ? (
                    <p className="pnl__freeze-note">
                      {zoneLabel(zone)}ヒット想定 · {yen(pnl)}
                      （これ以上の値動きは反映しません）
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="pnl__card pnl__card--wide">
          <h3 className="pnl__card-title">保有中の含み損益（建玉ごと）</h3>
          <p className="pnl__card-lead">
            複数あるときは1件ずつ分けて表示します。利確・損切圏内の建玉は、その水準ヒット時の円建て損益で固定します。
          </p>
          <p
            className={`pnl__total ${openUpnl >= 0 ? "is-up" : "is-down"}${anyFrozen ? " pnl__total--frozen" : ""}`}
          >
            合計 {yen(openUpnl)}
            {positions.length > 0 ? (
              <span className="pnl__total-note">
                {" "}
                · {positions.length} 建玉
                {anyFrozen
                  ? `（うち ${frozenCount} 件は圏内固定）`
                  : ""}
              </span>
            ) : null}
          </p>
          {anyFrozen ? (
            <p className="pnl__freeze-banner" role="status">
              利確／損切圏の建玉は合計にも固定円額を反映しています（合計{" "}
              <strong className={openUpnl >= 0 ? "is-up" : "is-down"}>
                {yen(openUpnl)}
              </strong>
              ）。
            </p>
          ) : null}
          {positions.length === 0 ? (
            <p className="pnl__empty">建玉はありません</p>
          ) : (
            <ul className="pnl__tickets">
              {positions.map((p, idx) => {
                const row = positionRows[idx];
                const { pnl, move, zone, frozen, valuedAt } = row;
                const sideKey = p.side === "buy" ? "long" : "short";
                return (
                  <li
                    key={p.id}
                    className={`pnl__ticket pnl__ticket--${sideKey}${frozen ? " pnl__ticket--frozen" : ""}`}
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
                        <dt>{frozen ? "評価" : "現在"}</dt>
                        <dd>
                          {frozen ? formatPx(valuedAt) : formatPx(mark)}
                          {frozen ? (
                            <span className="pnl__eval-live">
                              {" "}
                              （相場 {formatPx(mark)}）
                            </span>
                          ) : null}
                        </dd>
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
                            {frozen ? "・固定" : ""}
                          </span>
                        ) : null}
                      </p>
                    )}
                    <p
                      className={`pnl__amount pnl__amount--ticket ${pnl >= 0 ? "is-up" : "is-down"}${frozen ? " pnl__amount--frozen" : ""}`}
                    >
                      {frozen ? "固定損益" : "この建玉の損益"} {yen(pnl)}
                    </p>
                    {frozen ? (
                      <p className="pnl__freeze-note">
                        {zoneLabel(zone)}ヒット · この建玉は{" "}
                        <strong className={pnl >= 0 ? "is-up" : "is-down"}>
                          {yen(pnl)}
                        </strong>
                        で固定（値動きはこれ以上反映しません）
                      </p>
                    ) : null}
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
