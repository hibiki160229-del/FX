"use client";

import { DEMO_LIMITS as L } from "@/lib/broker/mt5-demo-config";
import { useCallback, useEffect, useState } from "react";
import { utf16 } from "./Mt5Connect";

type Order = {
  id: string;
  side: "buy" | "sell";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  lots: number;
  fillPrice: number | null;
  status: string;
  reason: string | null;
  at: number;
};

type Status = {
  installed: boolean;
  enabled: boolean;
  closing: boolean;
  connected: boolean;
  canStart: boolean;
  mode: string | null;
  loginMasked: string | null;
  server: string | null;
  state: string | null;
  positions: number;
  dayPnlJpy: number;
  orders: Order[];
};

const STATUS: Record<string, string> = {
  queued: "送信待ち",
  sent: "送信済み",
  filled: "約定",
  rejected: "見送り",
  expired: "取消",
};

const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;

export function Mt5Demo() {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/desk/mt5-demo", { cache: "no-store" });
      if (res.ok) setStatus(await res.json());
    } catch {
      // keep the last status
    }
  }, []);

  const active = open || status?.enabled === true;
  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
    const id = setInterval(load, active ? 10_000 : 60_000);
    return () => clearInterval(id);
  }, [load, active]);

  const send = async (action: "download" | "start" | "stop" | "revoke") => {
    if (action === "start" && !window.confirm("デモ口座で自動売買を開始しますか？")) return;
    if (action === "revoke" && !window.confirm("解除すると、今のデモ用ファイルは使えなくなります。")) return;
    setBusy(true);
    setNote("");
    try {
      const res = await fetch("/api/desk/mt5-demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, origin }),
      });
      if (res.status === 409) {
        setNote("MT5 でデモ口座にログインしてから開始してください。");
        await load();
      } else {
        if (!res.ok) throw new Error();
        const json = await res.json();
        if (action === "download") {
          const url = URL.createObjectURL(utf16(json.source));
          const a = document.createElement("a");
          a.href = url;
          a.download = "MoneyGameDemo.mq5";
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
          setNote("MoneyGameDemo.mq5 をダウンロードしました。");
          await load();
        } else {
          setStatus(json);
          if (action === "stop") setNote("停止しました。保有中のポジションは MT5 が決済します。");
        }
      }
    } catch {
      setNote(
        action === "stop"
          ? "停止できませんでした。もう一度押すか、MT5 の「アルゴリズム取引」をオフにしてください。"
          : "うまくいきませんでした。もう一度お試しください。",
      );
    }
    setBusy(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(origin);
      setNote("コピーしました。");
    } catch {
      setNote("コピーできませんでした。URL を選択してコピーしてください。");
    }
  };

  const label = !status ? "確認中…" : status.enabled ? "オン" : "オフ";
  const stopButton = (
    <button type="button" className="btn btn--sell btn--sm" disabled={busy} onClick={() => send("stop")}>
      今すぐ停止
    </button>
  );

  const steps = (
    <>
      <ol>
        <li>Windows の MT5 で、デモ口座（OANDA-Japan MT5 Demo）にログインします。</li>
        <li>
          初めての MT5 だけ: Ctrl+O →「エキスパートアドバイザ」→「WebRequestを許可するURLリスト」に
          <code>{origin}</code>
          <button type="button" className="btn btn--ghost btn--sm" onClick={copy}>コピー</button>
          を追加します。
        </li>
        <li>下のボタンでファイルをダウンロードします。何度取っても同じファイルです。</li>
        <li>MT5 の「ファイル」→「データフォルダを開く」→「MQL5」→「Experts」を開き、ダウンロードしたファイルをそこへドラッグします。</li>
        <li>MT5 で F4 を押し、左の一覧の「Experts」→「MoneyGameDemo.mq5」をダブルクリックして F7 を押します。</li>
        <li>MT5 に戻り、「MoneyGameDemo」をチャートにドラッグ。「共有」タブの「アルゴリズム取引を許可」にチェックして「OK」を押し、上の「アルゴリズム取引」をオンにします。</li>
      </ol>
      <button type="button" className="btn btn--primary" disabled={busy || !status} onClick={() => send("download")}>
        デモ用ファイルをダウンロード
      </button>
    </>
  );

  return (
    <div className="mt5-demo">
      <details className="mt5-connect" onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>デモ自動売買: {label}</summary>
        <div className="desk-session__rows">
          <p>MT5 のデモ口座だけで動きます。本番口座では注文しません。</p>
          {status?.connected ? (
            <p>
              {status.server ?? "MT5"}
              {status.loginMasked ? `（口座 ${status.loginMasked}）` : ""}:{" "}
              {status.enabled || status.state !== "待機中" ? status.state : "開始できます"}
              {status.mode === "demo" ? ` ／ 保有 ${status.positions} 件 ／ 今日 ${yen(status.dayPnlJpy)}` : ""}
            </p>
          ) : status?.installed ? (
            <p>MT5 からの接続を待っています。</p>
          ) : null}
          {status?.closing ? <p>決済を待っています。</p> : null}
          <div className="desk-session__actions">
            {status?.enabled ? (
              stopButton
            ) : (
              <button type="button" className="btn btn--buy" disabled={busy || !status?.canStart} onClick={() => send("start")}>
                デモ自動売買を開始
              </button>
            )}
          </div>
          {status?.connected ? (
            <details>
              <summary>入れ方をもう一度見る</summary>
              <div className="desk-session__rows">{steps}</div>
            </details>
          ) : (
            steps
          )}
          {status && status.orders.length > 0 ? (
            <ul className="mt5-demo__orders">
              {status.orders.map((o) => (
                <li key={o.id}>
                  {new Date(o.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}{" "}
                  {o.side === "buy" ? "買い" : "売り"} {o.lots.toFixed(2)}ロット @{(o.fillPrice ?? o.entry).toFixed(3)}（損切{" "}
                  {o.stopLoss.toFixed(3)} / 利確 {o.takeProfit.toFixed(3)}） {STATUS[o.status]}
                  {o.reason ? `: ${o.reason}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          <details>
            <summary>安全のための制限</summary>
            <ul>
              <li>USD/JPY のみ。すべての注文に損切りと利確を付けます。</li>
              <li>
                数量は最大 {(L.maxUnits / L.unitsPerLot).toFixed(2)} ロット（アプリの損益計算と同じ {L.maxUnits.toLocaleString()} 通貨）。
                1回の損失が {yen(L.riskPerTradeJpy)} を超えるときは減らします。
              </li>
              <li>1日の損失上限 {yen(L.dailyLossJpy)}（予算 {yen(L.budgetJpy)} の3%）。同時保有 {L.maxPositions} 件、1日 {L.maxTradesPerDay} 回まで、間隔 {L.cooldownSec / 60} 分以上。</li>
              <li>{L.maxSignalAgeSec} 秒より古いシグナル、{L.maxDriftPips} pips を超える値動き、{L.maxSpreadPips} pip を超えるスプレッドは見送ります。</li>
            </ul>
          </details>
          {status?.installed && !status.enabled ? (
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => send("revoke")}>
              デモ接続を解除
            </button>
          ) : null}
        </div>
      </details>
      {status?.enabled && !open ? stopButton : null}
      {note ? <p role="status">{note}</p> : null}
    </div>
  );
}
