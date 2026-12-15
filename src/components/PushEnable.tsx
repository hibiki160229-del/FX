"use client";

import { useCallback, useEffect, useState } from "react";

type Status =
  | "loading"
  | "unsupported"
  | "ios-install"
  | "denied"
  | "off"
  | "on"
  | "error";

type Props = {
  /** Last successful server watcher/keepalive tick (ms). */
  watcherAt?: number | null;
};

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone() {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function formatWatcherAt(ms: number) {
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

export function PushEnable({ watcherAt = null }: Props) {
  const [status, setStatus] = useState<Status>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      if (isIos() && !isStandalone()) {
        setStatus("ios-install");
        return;
      }
      setStatus("unsupported");
      return;
    }
    if (isIos() && !isStandalone()) {
      setStatus("ios-install");
      return;
    }
    if (Notification.permission === "denied") {
      setStatus("denied");
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setStatus(sub ? "on" : "off");
    } catch {
      setStatus("off");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setStatus(isIos() && !isStandalone() ? "ios-install" : "unsupported");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      // Pick up network-only SW (clears stale Cache Storage after publish).
      void reg.update();
      await navigator.serviceWorker.ready;

      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setStatus(perm === "denied" ? "denied" : "off");
        setMessage("通知が許可されませんでした");
        return;
      }

      const vapidRes = await fetch("/api/push/vapid", { cache: "no-store" });
      if (!vapidRes.ok) throw new Error("VAPID");
      const { publicKey } = (await vapidRes.json()) as { publicKey: string };

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });

      const save = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (!save.ok) {
        let reason = "";
        try {
          const err = (await save.json()) as { reason?: string; error?: string };
          reason = err.reason || err.error || "";
        } catch {
          /* ignore */
        }
        if (reason === "endpoint_host_not_allowed") {
          setStatus("error");
          setMessage(
            "この端末のプッシュ配信先が許可リスト外です。アプリを更新後にもう一度オンにしてください",
          );
          return;
        }
        throw new Error(reason || "subscribe");
      }

      setStatus("on");
      setMessage("スマホ通知オン — デスクを閉じてもシグナルが届きます");
    } catch {
      setStatus("error");
      setMessage(
        "通知の設定に失敗しました。HTTPS・通知許可、iPhone はホーム画面追加後かを確認してください",
      );
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setStatus("off");
      setMessage("スマホ通知をオフにしました");
    } catch {
      setMessage("オフにできませんでした");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="push" id="push-enable" aria-label="スマホ通知">
      <div className="push__head">
        <h2 className="push__title">スマホ通知</h2>
        <span className={`push__pill push__pill--${status}`}>
          {status === "on"
            ? "オン"
            : status === "loading"
              ? "確認中"
              : status === "ios-install"
                ? "要ホーム追加"
                : status === "denied"
                  ? "拒否"
                  : status === "unsupported"
                    ? "非対応"
                    : "オフ"}
        </span>
      </div>
      <p className="push__lead">
        サーバーがシグナルを監視し、仮想エントリー・利確／損切・シグナル仮損益も更新します。デスクを閉じていても、買い／売りと利確／損切をプッシュします（同時の買い＋売りはBT勝率が高い側のみ／建玉中と逆方向は出さない）。
        {watcherAt != null && watcherAt > 0 ? (
          <>
            {" "}
            最終サーバー更新: {formatWatcherAt(watcherAt)}（Asia/Tokyo）。
          </>
        ) : (
          <>
            {" "}
            最終サーバー更新が未確認です。keepalive が生きていない可能性があります。
          </>
        )}
      </p>

      {status === "ios-install" && (
        <p className="push__hint">
          iPhone では Safari で「共有 → ホーム画面に追加」してから、追加したアイコンで開き、下のボタンで通知をオンにしてください（iOS 16.4+）。
        </p>
      )}
      {status === "unsupported" && (
        <p className="push__hint">
          このブラウザは Web Push に対応していません。Android Chrome か、ホーム追加後の iOS Safari を使ってください。
        </p>
      )}
      {status === "denied" && (
        <p className="push__hint">
          通知が拒否されています。端末のサイト設定から許可に変更してください。
        </p>
      )}

      <div className="push__actions">
        {status !== "on" && status !== "unsupported" && status !== "denied" && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || status === "ios-install" || status === "loading"}
            onClick={() => void enable()}
          >
            {busy ? "設定中…" : "通知をオンにする"}
          </button>
        )}
        {status === "on" && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => void disable()}
          >
            通知をオフ
          </button>
        )}
      </div>
      {message && <p className="push__flash">{message}</p>}
    </section>
  );
}
