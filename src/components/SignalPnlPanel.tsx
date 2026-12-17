"use client";

import type { SignalNotice } from "@/lib/notices";
import { LOT_JPY_NOTIONAL } from "@/lib/paper/broker";
import { isUsableMark } from "@/lib/paper/pnl";
import { selectSignalPnlLiveRows } from "@/lib/pnl/signal-pnl-rows";
import type { FloatingPnlState } from "@/lib/push/floating-pnl-store";
import { useMemo } from "react";

const REF_LOTS = 1;

type Props = {
  mark: number;
  notices: SignalNotice[];
  /** Where `mark` came from — server = always-on watcher while tab was closed. */
  markSource?: "live" | "server" | "bar" | "none";
  /** Last server open-MTM snapshot (fallback rows before notices hydrate). */
  remoteFloating?: FloatingPnlState | null;
  /** Sticky 固定仮損益 keys (`sig:…`) — exclude from open float panel. */
  fixedKeys?: ReadonlySet<string> | null;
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

/**
 * Live (non-frozen) シグナル仮損益 — sits above 固定仮損益 in the notices stack.
 * Values recompute from notices + mark; mark may be the always-on server mid
 * so the panel matches what updated while the desk was closed.
 */
export function SignalPnlPanel({
  mark,
  notices,
  markSource = "none",
  remoteFloating = null,
  fixedKeys = null,
}: Props) {
  const markOk = isUsableMark(mark);

  const { liveRows, frozenCount, usedRemote } = useMemo(
    () =>
      selectSignalPnlLiveRows({
        markOk,
        mark,
        notices,
        remoteSignals: remoteFloating?.signals ?? null,
        fixedKeys,
      }),
    [notices, mark, markOk, remoteFloating, fixedKeys],
  );

  const displayMark =
    markOk && !usedRemote
      ? mark
      : remoteFloating && isUsableMark(remoteFloating.mark)
        ? remoteFloating.mark
        : markOk
          ? mark
          : 0;
  const displayMarkOk = isUsableMark(displayMark);

  const markNote =
    usedRemote || markSource === "server"
      ? "（サーバー常時更新）"
      : markSource === "live"
        ? null
        : markSource === "bar"
          ? "（足の終値）"
          : null;

  return (
    <section
      className="pnl pnl--signal-near-notices"
      id="signal-pnl"
      aria-label="シグナル仮損益"
    >
      <header className="pnl__head">
        <h2 className="pnl__title">シグナル仮損益</h2>
        <p className="pnl__mark">
          現在値{" "}
          <strong>{displayMarkOk ? formatPx(displayMark) : "—"}</strong>
          {markNote ? (
            <span className="pnl__mark-note"> {markNote}</span>
          ) : null}
        </p>
      </header>
      <p className="pnl__card-lead">
        利確・損切前のシグナル評価のみ（仮想・参考 {REF_LOTS} lot＝約{" "}
        {yen(REF_LOTS * LOT_JPY_NOTIONAL)}{" "}
        想定）。圏内で固定されたものは下の「固定仮損益」へ移します。デスクを閉じてもサーバーが更新します（プロセス稼働中は約15秒、休止時は keepalive が約5分ごとのフルスキャン＋その間の約30秒間隔 MTM で起こします）。開いているデスクは約15秒でサーバー反映を取り込みます。
      </p>

      {liveRows.length === 0 ? (
        <p className="pnl__empty">
          {!displayMarkOk
            ? "現在値の取得待ちです"
            : frozenCount > 0
              ? "圏外のシグナルはありません（固定分は下の一覧へ）"
              : "まだ評価できるシグナルがありません"}
        </p>
      ) : (
        <ul className="pnl__list">
          {liveRows.map((row) => (
            <li
              key={row.key}
              className={`pnl__row pnl__row--${row.side}`}
            >
              <div className="pnl__row-top">
                <span className={`pnl__side pnl__side--${row.side}`}>
                  {row.labelJa}
                </span>
                <time className="pnl__when">{formatWhen(row.when)}</time>
              </div>
              <p className="pnl__row-title">{row.title}</p>
              <p className="pnl__meta">
                仮エントリー {formatPx(row.entryPrice)} → 現在{" "}
                {formatPx(displayMarkOk ? displayMark : row.valuedAt)}（
                {row.move >= 0 ? "+" : ""}
                {row.move.toFixed(3)}）
              </p>
              <p className="pnl__levels">
                利確 {formatPx(row.takeProfit)} / 損切 {formatPx(row.stopLoss)}
              </p>
              <p
                className={`pnl__amount ${row.pnl >= 0 ? "is-up" : "is-down"}`}
              >
                仮損益 {yen(row.pnl)}
                <span className="pnl__amount-note"> / {REF_LOTS} lot</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
