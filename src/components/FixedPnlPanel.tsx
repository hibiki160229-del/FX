"use client";

import { fetchApiJson } from "@/lib/client/api-json";
import {
  FIXED_PNL_FROM_MS,
  isOnOrAfterNoticeCutoff,
  type SignalNotice,
} from "@/lib/notices";
import { isUsableMark, zoneAwarePnl, type LevelZone } from "@/lib/paper/pnl";
import {
  loadFixedPnlLocal,
  mergeFixedPnlRows,
  saveFixedPnlLocal,
} from "@/lib/pnl/fixed-storage";
import type { PaperState } from "@/lib/types";
import { useEffect, useId, useMemo, useRef, useState } from "react";

const REF_LOTS = 1;

export { FIXED_PNL_FROM_MS };

export type FixedPnlRemoteRow = {
  key: string;
  title: string;
  when: number;
  zone: "tp" | "sl";
  pnl: number;
  kind: "signal" | "position";
};

type Props = {
  mark: number;
  notices: SignalNotice[];
  paper: PaperState | null;
  /** Server snapshots so phone shows 額 even before local freeze recompute. */
  remoteFixed?: FixedPnlRemoteRow[];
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
  side: "long" | "short" | "buy" | "sell";
  valuedAt: number;
};

/**
 * Always mounts the 固定仮損益 shell under シグナル仮損益.
 * Summary stays visible; history 一覧 expands via ＋.
 * Live freeze from notices/paper + shared server snapshots (cross-device 額).
 */
export function FixedPnlPanel({ mark, notices, paper, remoteFixed = [] }: Props) {
  const markOk = isUsableMark(mark);
  const positions = useMemo(() => paper?.positions ?? [], [paper]);
  const lastPublish = useRef("");
  const lastPublishAt = useRef(0);
  const pendingPayload = useRef<
    {
      key: string;
      title: string;
      when: number;
      zone: "tp" | "sl";
      pnl: number;
      kind: "signal" | "position";
      side: "long" | "short" | "buy" | "sell";
      valuedAt: number;
    }[] | null
  >(null);
  const pendingTimer = useRef<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyPanelId = useId();

  const liveItems = useMemo(() => {
    const items: FixedItem[] = [];
    if (!markOk) return items;

    for (const n of notices) {
      if (!isOnOrAfterNoticeCutoff(n.receivedAt)) continue;
      const z = zoneAwarePnl(
        n.side,
        n.entryPrice,
        mark,
        REF_LOTS,
        n.takeProfit,
        n.stopLoss,
      );
      if (!z.frozen || (z.zone !== "tp" && z.zone !== "sl")) continue;
      items.push({
        key: `sig:${n.id}`,
        title: n.title,
        when: n.receivedAt,
        zone: z.zone,
        pnl: z.pnl,
        kind: "signal",
        side: n.side,
        valuedAt: z.valuedAt,
      });
    }

    positions.forEach((p, idx) => {
      if (!isOnOrAfterNoticeCutoff(p.openedAt)) return;
      const row = zoneAwarePnl(
        p.side,
        p.entryPrice,
        mark,
        p.lots,
        p.takeProfit,
        p.stopLoss,
      );
      if (!row.frozen || (row.zone !== "tp" && row.zone !== "sl")) return;
      items.push({
        key: `pos:${p.id}`,
        title: p.note?.trim() || `建玉 #${idx + 1}`,
        when: p.openedAt,
        zone: row.zone,
        pnl: row.pnl,
        kind: "position",
        side: p.side,
        valuedAt: row.valuedAt,
      });
    });

    return items;
  }, [notices, positions, mark, markOk]);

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
    const map = new Map<string, FixedItem>();

    for (const r of remoteFixed) {
      if (!isOnOrAfterNoticeCutoff(r.when)) continue;
      if (r.zone !== "tp" && r.zone !== "sl") continue;
      if (!Number.isFinite(r.pnl)) continue;
      map.set(r.key, {
        key: r.key,
        title: r.title,
        when: r.when,
        zone: r.zone,
        pnl: r.pnl === 0 ? 0 : r.pnl,
        kind: r.kind,
        side: "long",
        valuedAt: Number.NaN,
      });
    }

    // Live freeze wins (fresher mark on this device)
    for (const i of liveItems) {
      map.set(i.key, i);
    }

    const items = [...map.values()].sort((a, b) => b.when - a.when);
    const profits = items.filter((i) => i.pnl > 0);
    const losses = items.filter((i) => i.pnl < 0);
    const flat = items.filter((i) => i.pnl === 0);
    const profitSum = profits.reduce((s, i) => s + i.pnl, 0);
    const lossSum = losses.reduce((s, i) => s + i.pnl, 0);
    const total = profitSum + lossSum;

    return { items, profits, losses, flat, profitSum, lossSum, total };
  }, [liveItems, remoteFixed]);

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
        利確圏・損切圏ヒットで円建て固定したペーパー評価です（これ以上の値動きは反映しません）。
        2026年11月30日（Asia/Tokyo）以降のシグナル・建玉のみ集計します（11/29以前は非表示）。
        履歴は ＋ で開きます。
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

      {historyOpen ? (
        <div id={historyPanelId} className="pnl__fixed-history">
          {fixedOverview.items.length === 0 ? (
            <p className="pnl__empty">
              {markOk || remoteFixed.length > 0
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
                  <h3 className="pnl__fixed-group-title is-down">損失</h3>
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
                  <h3 className="pnl__fixed-group-title">損益ゼロ</h3>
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
      ) : null}
    </section>
  );
}
