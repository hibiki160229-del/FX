"use client";

import type { SignalNotice } from "@/lib/notices";
import { LOT_JPY_NOTIONAL, realizedPnl } from "@/lib/paper/broker";
import { isUsableMark, zoneAwarePnl, type LevelZone } from "@/lib/paper/pnl";
import type { PaperState, TradeLogEntry } from "@/lib/types";
import { useMemo } from "react";

const REF_LOTS = 1;

type Props = {
  mark: number;
  notices: SignalNotice[];
  paper: PaperState | null;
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

type SignalRow = {
  n: SignalNotice;
  pnl: number;
  move: number;
  zone: LevelZone;
  frozen: boolean;
  valuedAt: number;
};

export function PnlTracker({ mark, notices, paper }: Props) {
  const markOk = isUsableMark(mark);

  const signalRows = useMemo((): SignalRow[] => {
    if (!markOk) return [];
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
  }, [notices, mark, markOk]);

  const liveSignalRows = useMemo(
    () => signalRows.filter((r) => !r.frozen),
    [signalRows],
  );
  const frozenSignalRows = useMemo(
    () => signalRows.filter((r) => r.frozen),
    [signalRows],
  );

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

  const openUpnl = useMemo(
    () => positionRows.reduce((sum, r) => sum + r.pnl, 0),
    [positionRows],
  );
  const anyFrozen = positionRows.some((r) => r.frozen);
  const frozenCount = positionRows.filter((r) => r.frozen).length;

  /** Fixed paper overview: signal band-frozen rows + open tickets in band. */
  const fixedOverview = useMemo(() => {
    const items: {
      key: string;
      title: string;
      when: number;
      zone: LevelZone;
      pnl: number;
      kind: "signal" | "position";
    }[] = [];

    for (const r of frozenSignalRows) {
      items.push({
        key: `sig:${r.n.id}:${r.n.receivedAt}`,
        title: r.n.title,
        when: r.n.receivedAt,
        zone: r.zone,
        pnl: r.pnl,
        kind: "signal",
      });
    }

    positions.forEach((p, idx) => {
      const row = positionRows[idx];
      if (!row?.frozen) return;
      items.push({
        key: `pos:${p.id}`,
        title: p.note?.trim() || `建玉 #${idx + 1}`,
        when: p.openedAt,
        zone: row.zone,
        pnl: row.pnl,
        kind: "position",
      });
    });

    const profits = items.filter((i) => i.pnl > 0);
    const losses = items.filter((i) => i.pnl < 0);
    const flat = items.filter((i) => i.pnl === 0);
    const profitSum = profits.reduce((s, i) => s + i.pnl, 0);
    const lossSum = losses.reduce((s, i) => s + i.pnl, 0);
    const total = profitSum + lossSum;

    return { items, profits, losses, flat, profitSum, lossSum, total };
  }, [frozenSignalRows, positions, positionRows]);

  return (
    <section className="pnl" id="pnl-tracker" aria-label="損益">
      <header className="pnl__head">
        <h2 className="pnl__title">損益</h2>
        <p className="pnl__mark">
          現在値 <strong>{markOk ? formatPx(mark) : "—"}</strong>
        </p>
      </header>
      <p className="pnl__lead">
        お知らせのシグナルでその時点のエントリーなら今いくらだったか、保有中の含み損益、決済後の実現損益をまとめて表示します（仮想・参考{" "}
        {REF_LOTS} lot＝約 {yen(REF_LOTS * LOT_JPY_NOTIONAL)}{" "}
        想定）。利確圏・損切圏で固定した円額は「固定仮損益」に一覧します。
      </p>

      <div className="pnl__grid">
        <div className="pnl__card">
          <h3 className="pnl__card-title">シグナル仮損益</h3>
          <p className="pnl__card-lead">
            利確・損切前のシグナル評価のみ。圏内で固定されたものは下の「固定仮損益」へ移します。
          </p>
          {liveSignalRows.length === 0 ? (
            <p className="pnl__empty">
              {signalRows.length > 0
                ? "圏外のシグナルはありません（固定分は右／下の一覧へ）"
                : "まだ評価できるシグナルがありません"}
            </p>
          ) : (
            <ul className="pnl__list">
              {liveSignalRows.map(({ n, pnl, move }) => (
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

        <div className="pnl__card pnl__card--fixed" id="fixed-pnl">
          <h3 className="pnl__card-title">固定仮損益</h3>
          <p className="pnl__card-lead">
            利確圏・損切圏ヒットで円建て固定したペーパー評価の一覧です（これ以上の値動きは反映しません）。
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

          {fixedOverview.items.length === 0 ? (
            <p className="pnl__empty">圏内固定中のシグナル・建玉はありません</p>
          ) : (
            <ul className="pnl__fixed-list">
              {fixedOverview.profits.length > 0 ? (
                <li className="pnl__fixed-group">
                  <h4 className="pnl__fixed-group-title is-up">利益</h4>
                  <ul className="pnl__list">
                    {fixedOverview.profits.map((item) => (
                      <li key={item.key} className="pnl__row pnl__row--frozen">
                        <div className="pnl__row-top">
                          <span className="pnl__side pnl__side--neutral">
                            {item.kind === "signal" ? "シグナル" : "建玉"} ·{" "}
                            {zoneLabel(item.zone)}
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
                  <h4 className="pnl__fixed-group-title is-down">損失</h4>
                  <ul className="pnl__list">
                    {fixedOverview.losses.map((item) => (
                      <li key={item.key} className="pnl__row pnl__row--frozen">
                        <div className="pnl__row-top">
                          <span className="pnl__side pnl__side--neutral">
                            {item.kind === "signal" ? "シグナル" : "建玉"} ·{" "}
                            {zoneLabel(item.zone)}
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
                  <h4 className="pnl__fixed-group-title">損益ゼロ</h4>
                  <ul className="pnl__list">
                    {fixedOverview.flat.map((item) => (
                      <li key={item.key} className="pnl__row pnl__row--frozen">
                        <div className="pnl__row-top">
                          <span className="pnl__side pnl__side--neutral">
                            {item.kind === "signal" ? "シグナル" : "建玉"} ·{" "}
                            {zoneLabel(item.zone)}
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

        <div className="pnl__card pnl__card--wide">
          <h3 className="pnl__card-title">保有中の含み損益（建玉ごと）</h3>
          <p className="pnl__card-lead">
            複数あるときは1件ずつ分けて表示します。圏内固定の建玉は上の「固定仮損益」一覧にも集計されます。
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
