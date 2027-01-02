"use client";

import { useCallback, useEffect, useState } from "react";

type Status = {
  issued: boolean;
  connected: boolean;
  lastHeartbeatMs: number | null;
  loginMasked: string | null;
  server: string | null;
};

/** MetaEditor reads Japanese reliably from UTF-16 with a byte order mark. */
export function utf16(text: string): Blob {
  const bytes = new Uint8Array(2 + text.length * 2);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0xfeff, true);
  for (let i = 0; i < text.length; i++) view.setUint16(2 + i * 2, text.charCodeAt(i), true);
  return new Blob([bytes], { type: "application/octet-stream" });
}

export function Mt5Connect() {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/desk/mt5", { cache: "no-store" });
      if (res.ok) setStatus(await res.json());
    } catch {
      // keep the last status
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
    const id = setInterval(load, open ? 10_000 : 60_000);
    return () => clearInterval(id);
  }, [load, open]);

  const send = async (action: "issue" | "revoke") => {
    if (action === "revoke" && !window.confirm("MT5 との接続を解除しますか？")) return;
    if (action === "issue" && status?.issued && !window.confirm("取り直すと、前のファイルは使えなくなります。")) return;
    setBusy(true);
    setNote("");
    try {
      const res = await fetch("/api/desk/mt5", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, origin }),
      });
      if (!res.ok) throw new Error();
      const json = (await res.json()) as { source?: string };
      if (json.source) {
        const url = URL.createObjectURL(utf16(json.source));
        const a = document.createElement("a");
        a.href = url;
        a.download = "MoneyGameBridge.mq5";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setNote("MoneyGameBridge.mq5 をダウンロードしました。");
      } else setNote("接続を解除しました。");
      await load();
    } catch {
      setNote("うまくいきませんでした。もう一度お試しください。");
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

  const label = !status
    ? "確認中…"
    : !status.issued
      ? "未設定"
      : status.connected
        ? "接続中"
        : "未接続";

  return (
    <details className="mt5-connect" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>MT5接続: {label}</summary>
      <div className="desk-session__rows">
        {status?.issued && status.connected ? (
          <p>
            {status.server}（口座 {status.loginMasked}）とつながっています。注文は出しません。
          </p>
        ) : (
          <>
            {status?.issued && status.lastHeartbeatMs ? (
              <p>最終受信: {new Date(status.lastHeartbeatMs).toLocaleString("ja-JP")}。MT5 を開いてログインしてください。</p>
            ) : null}
            <p>接続の確認だけを行います。注文は出しません。Windows PC で操作してください。</p>
            <ol>
              <li>OANDA の MT5 を開き、ワンタイムパスワードでログインします。</li>
              <li>
                MT5 の「ツール」→「オプション」→「エキスパートアドバイザ」で「WebRequestを許可するURLリスト」にチェックを入れ、
                <code>{origin}</code>{" "}
                <button type="button" className="btn btn--ghost btn--sm" onClick={copy}>コピー</button>{" "}
                を追加（「+」の行をダブルクリック）して「OK」を押します。
              </li>
              <li>下のボタンでファイルをダウンロードします（このファイルは人に渡さないでください）。</li>
              <li>MT5 の「ファイル」→「データフォルダを開く」→「MQL5」→「Experts」にファイルを移します。</li>
              <li>そのファイルをダブルクリックし、開いた画面で F7 キーを押します。</li>
              <li>MT5 に戻り、「ナビゲータ」の「エキスパートアドバイザ」を右クリック→「更新」。「MoneyGameBridge」をチャートにドラッグして「OK」を押します。</li>
            </ol>
          </>
        )}
        <div className="desk-session__actions">
          <button type="button" className="btn btn--primary" disabled={busy || !status} onClick={() => send("issue")}>
            {status?.issued ? "接続ファイルを取り直す" : "接続ファイルをダウンロード"}
          </button>
          {status?.issued ? (
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => send("revoke")}>
              接続を解除
            </button>
          ) : null}
        </div>
        {note ? <p role="status">{note}</p> : null}
      </div>
    </details>
  );
}
