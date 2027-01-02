"use client";

import { solveUnlockChallenge, type UnlockChallenge, type UnlockProof } from "@/lib/unlock-proof";
import { FormEvent, useState } from "react";

/** Login form. The server decides whether to render the desk. */
export function DeskGate({ passwordConfigured }: { passwordConfigured: boolean }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const send = (proof?: UnlockProof) => fetch("/api/desk/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ password, proof }),
      });
      type Reply = ({ ok?: boolean; messageJa?: string; error?: string } & Partial<UnlockChallenge>) | null;
      let res = await send();
      let json = (await res.json().catch(() => null)) as Reply;
      if (json?.error === "proof_required" && json.challenge && json.bits) {
        res = await send(await solveUnlockChallenge({ challenge: json.challenge, bits: json.bits }));
        json = (await res.json().catch(() => null)) as Reply;
      }
      if (res.ok && json?.ok === true) {
        window.location.reload();
        return;
      }
      setError(json?.messageJa ?? "解除できませんでした。しばらくしてから再試行してください。");
    } catch {
      setError("解除できませんでした。しばらくしてから再試行してください。");
    }
    setBusy(false);
  };

  return (
    <div className="desk-gate">
      <form className="desk-gate__card" onSubmit={onSubmit}>
        <h1 className="desk-gate__title">マネーゲーム</h1>
        <p className="desk-gate__lead">パスワードを入力してデスクを開きます。</p>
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
              required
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
            デスクパスワードが未設定です。App Secrets に DESK_PASSWORD を追加してください。
          </p>
        )}
        {error ? (
          <p className="desk-gate__error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}
