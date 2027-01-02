"use client";

import { Mt5Connect } from "@/components/Mt5Connect";
import { Mt5Demo } from "@/components/Mt5Demo";
import { useEffect, useState } from "react";

type Status = { lastOkAt: number | null; lastError: string | null };

const post = (url: string, body: unknown = {}) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export function DeskSessionBar({ canLogout }: { canLogout: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/desk/cron", { cache: "no-store" });
        if (res.status === 401) window.location.reload();
        else if (res.ok) setStatus(await res.json());
      } catch {
        // keep the last status
      }
    };
    void load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);

  const logout = async (all: boolean) => {
    if (all && !window.confirm("すべての端末からログアウトしますか？")) return;
    const res = await post("/api/desk/logout", { all }).catch(() => null);
    if (res?.ok) window.location.reload();
    else setNote("ログアウトできませんでした。");
  };

  const showToken = async (rotate: boolean) => {
    if (rotate && !window.confirm("作り直すと、今の自動更新の設定は使えなくなります。")) return;
    const res = await post("/api/desk/cron", { rotate }).catch(() => null);
    const json = res?.ok ? await res.json() : null;
    if (json?.token) {
      setToken(json.token);
      setNote("");
    } else setNote("取得できませんでした。");
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNote("コピーしました。");
    } catch {
      setNote("コピーできませんでした。長押しで選択してください。");
    }
  };

  const url = token ? `${window.location.origin}/api/cron/tick` : "";
  const rows: [string, string][] = token
    ? [
        ["URL", url],
        ["ヘッダー名", "x-enmyaku-tick-token"],
        ["ヘッダーの値", token],
        ["予備用URL", `${url}?src=backup`],
      ]
    : [];
  const stale = status != null && (!status.lastOkAt || Date.now() - status.lastOkAt > 5 * 60_000);

  return (
    <div className="desk-session">
      <details>
        <summary>
          自動更新:{" "}
          {status == null
            ? "確認中…"
            : status.lastOkAt
              ? `最終 ${new Date(status.lastOkAt).toLocaleString("ja-JP")}${stale ? "（停止中）" : ""}`
              : "未設定"}
          {status?.lastError ? "・エラーあり" : ""}
        </summary>
        {token ? (
          <div className="desk-session__rows">
            {rows.map(([label, value]) => (
              <div key={label} className="desk-session__row">
                <span>{label}</span>
                <code>{value}</code>
                <button type="button" className="btn btn--ghost" onClick={() => copy(value)}>
                  コピー
                </button>
              </div>
            ))}
            <button type="button" className="btn btn--ghost" onClick={() => showToken(true)}>
              キーを作り直す
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn--ghost" onClick={() => showToken(false)}>
            設定値を表示
          </button>
        )}
      </details>
      {canLogout ? (
        <div className="desk-session__actions">
          <button type="button" className="btn btn--ghost" onClick={() => logout(false)}>
            ログアウト
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => logout(true)}>
            全端末ログアウト
          </button>
        </div>
      ) : null}
      {note ? <p role="status">{note}</p> : null}
      <Mt5Connect />
      <Mt5Demo />
    </div>
  );
}
