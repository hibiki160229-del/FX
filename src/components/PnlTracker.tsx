"use client";

import { LOT_JPY_NOTIONAL, realizedPnl } from "@/lib/paper/broker";
import { isUsableMark, zoneAwarePnl, type LevelZone } from "@/lib/paper/pnl";
import type { FloatingPnlState } from "@/lib/push/floating-pnl-store";
import type { PaperState, TradeLogEntry } from "@/lib/types";
import { useMemo } from "react";

type Props = {
  mark: number;
  paper: PaperState | null;
  markSource?: "live" | "server" | "bar" | "none";
  remoteFloating?: FloatingPnlState | null;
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

function zoneLabel(zone: LevelZone) {
  if (zone === "tp") return "利確圏";
  if (zone === "sl") return "損切圏";
  return null;
}

function closedTrades(history: TradeLogEntry[]) {
  return history.filter((t) => t.pnl !== 0);
}

export function PnlTracker({
  mark,
  paper,
  markSource = "none",
  remoteFloating = null,
}: Props) {
  const markOk = isUsableMark(mark);

  const positions = useMemo(() => paper?.positions ?? [], [paper]);
  const closed = paper ? closedTrades(paper.history) : [];
  const totalRealized = paper ? realizedPnl(paper.history) : 0;

  const positionRows = useMemo(() => {
    if (!markOk || positions.length === 0) return [];
    return positions.map((p) =>
      zoneAwarePnl(
        p.side,
        p.entryPrice,
        mark,
        p.lots,
        p.takeProfit,
        p.stopLoss,
      ),
    );
  }, [positions, mark, markOk]);

  const openUpnl = useMemo(() => {
    if (positionRows.length > 0) {
      return positionRows.reduce((sum, r) => sum + r.pnl, 0);
    }
    // Paper not hydrated yet — use always-on server open MTM total.
    return (remoteFloating?.positions ?? []).reduce((sum, r) => sum + r.pnl, 0);
  }, [positionRows, remoteFloating]);
  const anyFrozen = positionRows.some((r) => r.frozen);
  const frozenCount = positionRows.filter((r) => r.frozen).length;
  const markNote =
    markSource === "server"
      ? "（サーバー常時更新）"
      : markSource === "bar"
        ? "（足の終値）"
        : null;

  return (
    <section className="pnl" id="pnl-tracker" aria-label="損益">
      <header className="pnl__head">
        <h2 className="pnl__title">損益</h2>
        <p className="pnl__mark">
          現在値 <strong>{markOk ? formatPx(mark) : "—"}</strong>
          {markNote ? (
            <span className="pnl__mark-note"> {markNote}</span>
          ) : null}
        </p>
      </header>
      <p className="pnl__lead">
        保有中の含み損益と決済後の実現損益です（仮想・参考 1 lot＝約{" "}
        {yen(LOT_JPY_NOTIONAL)} 想定）。シグナル評価はお知らせ下の{" "}
        <a href="#signal-pnl">シグナル仮損益</a>
        、圏内固定の円額は{" "}
        <a href="#fixed-pnl">固定仮損益</a>（＋で履歴一覧）にあります。
      </p>

      <div className="pnl__grid">
        <div className="pnl__card pnl__card--wide">
          <h3 className="pnl__card-title">保有中の含み損益（建玉ごと）</h3>
          <p className="pnl__card-lead">
            複数あるときは1件ずつ分けて表示します。圏内固定の建玉は上の「固定仮損益」にも集計されます。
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
          {positions.length === 0 ? (
            <p className="pnl__empty">建玉はありません</p>
          ) : !markOk ? (
            <p className="pnl__empty">現在値の取得待ちです</p>
          ) : (
            <ul className="pnl__tickets">
              {positions.map((p, idx) => {
                const row = positionRows[idx];
                if (!row) return null;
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
