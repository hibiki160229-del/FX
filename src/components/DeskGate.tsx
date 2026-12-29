"use client";

import { fetchApiJson } from "@/lib/client/api-json";
import { FormEvent, useCallback, useEffect, useState } from "react";

type SessionPayload = {
  unlocked?: boolean;
  passwordConfigured?: boolean;
};

export function DeskGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [passwordConfigured, setPasswordConfigured] = useState(true);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const result = await fetchApiJson<SessionPayload>("/api/desk/session");
    if (!result.ok) {
      setUnlocked(false);
      setReady(true);
      return;
    }
    setUnlocked(result.data.unlocked === true);
    setPasswordConfigured(result.data.passwordConfigured !== false);
    setReady(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/desk/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ password }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        messageJa?: string;
        error?: string;
      } | null;
      if (!res.ok || json?.ok !== true) {
        setError(
          json?.messageJa ??
            (json?.error === "password_not_configured"
              ? "デスクパスワードが未設定です。App Secrets に DESK_PASSWORD を追加してください。"
              : "パスワードが違います。"),
        );
        return;
      }
      setPassword("");
      await refresh();
    } catch {
      setError("解除できませんでした。しばらくしてから再試行してください。");
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return (
      <div className="desk-gate">
        <p className="desk-gate__status">デスクの状態を確認しています…</p>
      </div>
    );
  }

  if (unlocked) {
    return <>{children}</>;
  }

  return (
    <div className="desk-gate">
      <form className="desk-gate__card" onSubmit={onSubmit}>
        <h2 className="desk-gate__title">デスクを開く</h2>
        <p className="desk-gate__lead">
          共有の取引状態はパスワードで保護されています。オーナーだけが解除できます。
        </p>
        {passwordConfigured ? (
          <>
            <label className="desk-gate__label" htmlFor="desk-password">
              パスワード
            </label>
            <input
              id="desk-password"
              className="desk-gate__input"
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
            <button className="btn btn--primary" type="submit" disabled={busy}>
              {busy ? "確認中…" : "解除"}
            </button>
          </>
        ) : (
          <p className="desk-gate__error">
            デスクパスワードが未設定です。App Secrets に DESK_PASSWORD
            を追加してください。
          </p>
        )}
        {error ? <p className="desk-gate__error">{error}</p> : null}
      </form>
    </div>
  );
}
