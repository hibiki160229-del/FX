"use client";

import type { SignalNotice } from "@/lib/notices";
import { isUsableMark, zoneAwarePnl, type LevelZone } from "@/lib/paper/pnl";
import type { PaperState } from "@/lib/types";
import { useMemo } from "react";

const REF_LOTS = 1;

/**
 * Fixed-PnL list starts at 2026-11-30 00:00 Asia/Tokyo
 * (= 2026-11-29T15:00:00.000Z). Earlier days are hidden from this panel.
 */
export const FIXED_PNL_FROM_MS = Date.parse("2026-11-30T00:00:00+09:00");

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
  kind: "signal" | "position";
};

function isOnOrAfterCutoff(whenMs: number) {
  return Number.isFinite(whenMs) && whenMs >= FIXED_PNL_FROM_MS;
}

export function FixedPnlPanel({ mark, notices, paper }: Props) {
  const markOk = isUsableMark(mark);
  const positions = useMemo(() => paper?.positions ?? [], [paper]);

  const fixedOverview = useMemo(() => {
    const items: FixedItem[] = [];

    if (markOk) {
      for (const n of notices) {
        if (!isOnOrAfterCutoff(n.receivedAt)) continue;
        const z = zoneAwarePnl(
          n.side,
          n.entryPrice,
          mark,
          REF_LOTS,
          n.takeProfit,
          n.stopLoss,
        );
        if (!z.frozen) continue;
        items.push({
          key: `sig:${n.id}:${n.receivedAt}`,
          title: n.title,
          when: n.receivedAt,
          zone: z.zone,
          pnl: z.pnl,
          kind: "signal",
        });
      }

      positions.forEach((p, idx) => {
        if (!isOnOrAfterCutoff(p.openedAt)) return;
        const row = zoneAwarePnl(
          p.side,
          p.entryPrice,
          mark,
          p.lots,
          p.takeProfit,
          p.stopLoss,
        );
        if (!row.frozen) return;
        items.push({
          key: `pos:${p.id}`,
          title: p.note?.trim() || `建玉 #${idx + 1}`,
          when: p.openedAt,
          zone: row.zone,
          pnl: row.pnl,
          kind: "position",
        });
      });
    }

    items.sort((a, b) => b.when - a.when);

    const profits = items.filter((i) => i.pnl > 0);
    const losses = items.filter((i) => i.pnl < 0);
    const flat = items.filter((i) => i.pnl === 0);
    const profitSum = profits.reduce((s, i) => s + i.pnl, 0);
    const lossSum = losses.reduce((s, i) => s + i.pnl, 0);
    const total = profitSum + lossSum;

    return { items, profits, losses, flat, profitSum, lossSum, total };
  }, [notices, positions, mark, markOk]);

  return (
    <section
      className="pnl pnl--fixed-near-notices"
      id="fixed-pnl"
      aria-label="固定仮損益"
    >
      <header className="pnl__head">
        <h2 className="pnl__title">固定仮損益</h2>
      </header>
      <p className="pnl__card-lead">
        利確圏・損切圏ヒットで円建て固定したペーパー評価の一覧です（これ以上の値動きは反映しません）。
        2026年11月30日（Asia/Tokyo）以降のシグナル・建玉のみ表示します。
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
        <p className="pnl__empty">
          {markOk
            ? "圏内固定中のシグナル・建玉はありません（11/30以降）"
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
                        {item.kind === "signal" ? "シグナル" : "建玉"} ·{" "}
                        {zoneLabel(item.zone)}
                      </span>
                      <time className="pnl__when">{formatWhen(item.when)}</time>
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
                        {item.kind === "signal" ? "シグナル" : "建玉"} ·{" "}
                        {zoneLabel(item.zone)}
                      </span>
                      <time className="pnl__when">{formatWhen(item.when)}</time>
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
                        {item.kind === "signal" ? "シグナル" : "建玉"} ·{" "}
                        {zoneLabel(item.zone)}
                      </span>
                      <time className="pnl__when">{formatWhen(item.when)}</time>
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
    </section>
  );
}
