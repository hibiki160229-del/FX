"use client";

import { CollapsibleSection } from "@/components/CollapsibleSection";
import { levelsForPosition } from "@/lib/alerts";
import {
  closedWinRate,
  closePosition,
  equity,
  openMarket,
  realizedPnl,
  unrealizedPnl,
  type OpenMarketOpts,
} from "@/lib/paper/broker";
import { isUsableMark, zoneAwarePnl } from "@/lib/paper/pnl";
import { resetPaperState, savePaperState } from "@/lib/paper/storage";
import type { OhlcvBar, PaperState } from "@/lib/types";
import { useState } from "react";

type Props = {
  state: PaperState;
  mark: number;
  bars: OhlcvBar[];
  onChange: (next: PaperState) => void;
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

function formatAt(ms: number) {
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

export function PaperTrading({ state, mark, bars, onChange }: Props) {
  const [lots, setLots] = useState(1);
  const [flash, setFlash] = useState<string | null>(null);
  const markOk = isUsableMark(mark);
  const upnl = markOk ? unrealizedPnl(state.positions, mark) : 0;
  const rpnl = realizedPnl(state.history);
  const eq = markOk ? equity(state, mark) : state.balance;
  const wr = closedWinRate(state.history);
  const frozenOpen = markOk
    ? state.positions.filter((p) => {
        const tp = p.takeProfit;
        const sl = p.stopLoss;
        if (tp == null && sl == null) return false;
        return zoneAwarePnl(p.side, p.entryPrice, mark, p.lots, tp, sl).frozen;
      }).length
    : 0;

  const commit = (next: PaperState, message?: string) => {
    savePaperState(next);
    onChange(next);
    if (message) {
      setFlash(message);
      window.setTimeout(() => setFlash(null), 2800);
    }
  };

  const trade = (
    side: "buy" | "sell",
    opts?: OpenMarketOpts & { lots?: number },
  ) => {
    if (!markOk) {
      setFlash("現在値の取得待ちです");
      window.setTimeout(() => setFlash(null), 2200);
      return false;
    }
    const size = Math.max(0.1, Number(opts?.lots ?? lots) || 0.1);
    const levels = levelsForPosition(side, mark, bars);
    const next = openMarket(state, side, size, mark, {
      takeProfit: opts?.takeProfit ?? levels.takeProfit,
      stopLoss: opts?.stopLoss ?? levels.stopLoss,
      note: opts?.note,
    });
    if (next === state) {
      setFlash("注文を受け付けられませんでした（レートまたはロットを確認）");
      window.setTimeout(() => setFlash(null), 2200);
      return false;
    }
    const tp = opts?.takeProfit ?? levels.takeProfit;
    const sl = opts?.stopLoss ?? levels.stopLoss;
    commit(
      next,
      side === "buy"
        ? `成行買い ${size} lot @ ${mark.toFixed(3)}（利確 ${tp.toFixed(3)} / 損切 ${sl.toFixed(3)}）`
        : `成行売り ${size} lot @ ${mark.toFixed(3)}（利確 ${tp.toFixed(3)} / 損切 ${sl.toFixed(3)}）`,
    );
    return true;
  };

  return (
    <div className="paper" id="paper-trading">
      <div className="paper__stats paper__stats--primary">
        <div>
          <span className="paper__label">残高</span>
          <strong>{yen(state.balance)}</strong>
        </div>
        <div>
          <span className="paper__label">評価額</span>
          <strong>{yen(eq)}</strong>
        </div>
        <div>
          <span className="paper__label">
            含み損益
            {frozenOpen > 0 ? "（圏内固定あり）" : ""}
          </span>
          <strong className={upnl >= 0 ? "is-up" : "is-down"}>{yen(upnl)}</strong>
        </div>
        <div>
          <span className="paper__label">実現損益</span>
          <strong className={rpnl >= 0 ? "is-up" : "is-down"}>{yen(rpnl)}</strong>
        </div>
      </div>
      <p className="paper__pnl-link">
        シグナル評価は <a href="#signal-pnl">シグナル仮損益</a>
        、含み・決済は <a href="#pnl-tracker">損益パネル</a>
        、圏内固定の円額は <a href="#fixed-pnl">固定仮損益</a>（＋で履歴）
        で確認できます。
      </p>

      <div className="paper__actions">
        <label className="paper__lots">
          ロット
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={lots}
            onChange={(e) =>
              setLots(Math.max(0.1, Number(e.target.value) || 0.1))
            }
          />
        </label>
        <button
          type="button"
          className="btn btn--buy"
          data-testid="paper-buy"
          onClick={() => trade("buy", { note: "手動・成行買い（仮想）" })}
        >
          成行買い
        </button>
        <button
          type="button"
          className="btn btn--sell"
          data-testid="paper-sell"
          onClick={() => trade("sell", { note: "手動・成行売り（仮想）" })}
        >
          成行売り
        </button>
      </div>
      {flash && (
        <p className="paper__flash" role="status">
          {flash}
        </p>
      )}

      <section className="paper__positions">
        <h3>
          建玉
          {state.positions.length > 0 ? (
            <span className="paper__positions-count">
              {" "}
              {state.positions.length} 件（1件ずつ表示）
            </span>
          ) : null}
        </h3>
        {state.positions.length === 0 ? (
          <p className="paper__empty">建玉はありません</p>
        ) : (
          <ul className="paper__tickets">
            {state.positions.map((p, idx) => {
              const fallback = levelsForPosition(p.side, p.entryPrice, bars);
              const tp = p.takeProfit ?? fallback.takeProfit;
              const sl = p.stopLoss ?? fallback.stopLoss;
              // Freeze only on stored TP/SL (same as auto-exit); fallback is display-only.
              const z = markOk
                ? zoneAwarePnl(
                    p.side,
                    p.entryPrice,
                    mark,
                    p.lots,
                    p.takeProfit,
                    p.stopLoss,
                  )
                : {
                    pnl: 0,
                    move: 0,
                    zone: "none" as const,
                    frozen: false,
                    valuedAt: mark,
                  };
              const { pnl, move, zone, frozen, valuedAt } = z;
              const closeMark = frozen ? valuedAt : mark;
              const showTpHit =
                markOk &&
                (frozen
                  ? zone === "tp"
                  : p.side === "buy"
                    ? mark >= tp
                    : mark <= tp);
              const showSlHit =
                markOk &&
                (frozen
                  ? zone === "sl"
                  : !showTpHit &&
                    (p.side === "buy" ? mark <= sl : mark >= sl));
              return (
                <li
                  key={p.id}
                  className={`paper__ticket paper__ticket--${p.side === "buy" ? "long" : "short"}${frozen ? " paper__ticket--frozen" : ""}`}
                >
                  <div className="paper__ticket-head">
                    <span className="paper__ticket-idx">#{idx + 1}</span>
                    <span
                      className={`paper__ticket-side paper__ticket-side--${p.side === "buy" ? "long" : "short"}`}
                    >
                      {p.side === "buy" ? "買い" : "売り"}
                    </span>
                    <span className="paper__ticket-lots">{p.lots} lot</span>
                    <time className="paper__ticket-when">
                      {formatAt(p.openedAt)}
                    </time>
                  </div>
                  {p.note ? (
                    <p className="paper__ticket-note">{p.note}</p>
                  ) : null}
                  <dl className="paper__ticket-stats">
                    <div>
                      <dt>建値</dt>
                      <dd>{p.entryPrice.toFixed(3)}</dd>
                    </div>
                    <div>
                      <dt>{frozen ? "評価" : "現在"}</dt>
                      <dd>
                        {frozen ? valuedAt.toFixed(3) : mark.toFixed(3)}
                        {frozen ? (
                          <span className="paper__eval-live">
                            {" "}
                            （相場 {mark.toFixed(3)}）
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
                    <div>
                      <dt>{frozen ? "固定損益" : "この建玉の損益"}</dt>
                      <dd
                        className={`${pnl >= 0 ? "is-up" : "is-down"}${frozen ? " paper__pnl-frozen" : ""}`}
                      >
                        {yen(pnl)}
                      </dd>
                    </div>
                  </dl>
                  <p className="paper__tpsl">
                    利確{" "}
                    <span className={showTpHit ? "is-up" : undefined}>
                      {tp.toFixed(3)}
                    </span>
                    {" / "}
                    損切{" "}
                    <span className={showSlHit ? "is-down" : undefined}>
                      {sl.toFixed(3)}
                    </span>
                    {showTpHit && (
                      <span className="paper__hint is-up">
                        {frozen ? " 利確圏・固定" : " 利確圏"}
                      </span>
                    )}
                    {showSlHit && (
                      <span className="paper__hint is-down">
                        {frozen ? " 損切圏・固定" : " 損切圏"}
                      </span>
                    )}
                  </p>
                  {frozen ? (
                    <p className="paper__freeze-note" role="status">
                      {zone === "tp" ? "利確圏" : "損切圏"}ヒット · この建玉は{" "}
                      <strong className={pnl >= 0 ? "is-up" : "is-down"}>
                        {yen(pnl)}
                      </strong>
                      で固定
                    </p>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    data-testid="paper-close"
                    onClick={() =>
                      commit(
                        closePosition(state, p.id, closeMark),
                        `建玉 #${idx + 1} 決済 @ ${closeMark.toFixed(3)}（${yen(pnl)}）`,
                      )
                    }
                  >
                    この建玉を決済
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CollapsibleSection
        title="明細・履歴"
        summary={`実現 ${yen(rpnl)} · 履歴 ${state.history.length} 件`}
        defaultOpen={false}
        className="paper__fold"
      >
        <div className="paper__stats paper__stats--secondary">
          <div>
            <span className="paper__label">実現損益</span>
            <strong className={rpnl >= 0 ? "is-up" : "is-down"}>
              {yen(rpnl)}
            </strong>
          </div>
          <div>
            <span className="paper__label">決済勝率</span>
            <strong>
              {wr.rate == null
                ? "—"
                : `${(wr.rate * 100).toFixed(0)}%（${wr.wins}勝/${wr.losses}敗）`}
            </strong>
          </div>
          <div>
            <span className="paper__label">参考レート</span>
            <strong>{markOk ? mark.toFixed(3) : "—"}</strong>
          </div>
        </div>

        <div className="paper__actions paper__actions--secondary">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            data-testid="paper-reset"
            onClick={() => commit(resetPaperState(), "口座をリセットしました")}
          >
            口座リセット
          </button>
        </div>

        <h3 className="paper__subhead">取引履歴</h3>
        {state.history.length === 0 ? (
          <p className="paper__empty">まだ取引がありません</p>
        ) : (
          <ul className="paper__list paper__list--log">
            {state.history.slice(0, 16).map((t) => (
              <li key={t.id}>
                <span>
                  <span className="paper__log-time">{formatAt(t.at)}</span>{" "}
                  {t.note} {t.lots}lot @ {t.price.toFixed(3)}
                </span>
                <span className={t.pnl >= 0 ? "is-up" : "is-down"}>
                  {t.pnl === 0 ? "—" : yen(t.pnl)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleSection>
    </div>
  );
}
