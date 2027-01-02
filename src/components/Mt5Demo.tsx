"use client";

import { DEMO_LIMITS as L } from "@/lib/broker/mt5-demo-config";
import { useCallback, useEffect, useState } from "react";
import { utf16 } from "./Mt5Connect";

type Order = {
  id: string;
  title: string;
  side: "buy" | "sell";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  fillPrice: number | null;
  status: string;
  exit: "tp" | "sl" | null;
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
  filled: "保有中",
  closed: "決済済み",
  rejected: "見送り",
  expired: "見送り",
};

const skipped = (o: Order) => o.status === "rejected" || o.status === "expired";

const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;

export function Mt5Demo() {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [onlySkipped, setOnlySkipped] = useState(false);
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

  const orders = status?.orders ?? [];
  const skippedCount = orders.filter(skipped).length;
  const shown = onlySkipped ? orders.filter(skipped) : orders;

  return (
    <div className="mt5-demo">
      <details className="mt5-connect" onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>デモ自動売買: {label}</summary>
        <div className="desk-session__rows">
          <p>アプリのシグナルどおりに、MT5 のデモ口座で売買します。本番口座では注文しません。</p>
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
          {status?.installed ? (
            <div className="mt5-demo__history">
              <label>
                <input type="checkbox" checked={onlySkipped} onChange={(e) => setOnlySkipped(e.target.checked)} />{" "}
                見送りだけ表示（{skippedCount}件）
              </label>
              {shown.length === 0 ? (
                <p>{onlySkipped ? "見送ったシグナルはありません。" : "まだ注文はありません。"}</p>
              ) : (
                <ul className="mt5-demo__orders">
                  {shown.map((o) => (
                    <li key={o.id}>
                      <strong>
                        {STATUS[o.status]}
                        {o.reason ? `: ${o.reason}` : ""}
                        {o.status === "closed" && o.exit ? `（アプリ側は${o.exit === "tp" ? "利確" : "損切り"}）` : ""}
                      </strong>
                      <br />
                      {new Date(o.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}{" "}
                      {o.side === "buy" ? "買い" : "売り"} {L.lots.toFixed(2)}ロット シグナル {o.entry.toFixed(3)}
                      {o.fillPrice != null ? ` / 約定 ${o.fillPrice.toFixed(3)}` : ""} / 損切 {o.stopLoss.toFixed(3)} / 利確{" "}
                      {o.takeProfit.toFixed(3)}
                      {o.title ? ` · ${o.title}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
          <details>
            <summary>売買のしかた</summary>
            <ul>
              <li>開始後に出たシグナルを、同じ方向・損切り・利確で {L.lots.toFixed(2)} ロットずつ注文します。</li>
              <li>複数のポジションを同時に持ちます。損失や回数の上限はありません。</li>
              <li>アプリ側で決済されたシグナルは、MT5 でも決済します。</li>
              <li>{L.maxSignalAgeSec / 60} 分以内に注文できなかったものや、証拠金が足りないものは見送ります。</li>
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
