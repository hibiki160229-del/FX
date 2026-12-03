"use client";

import {
  shouldAnnounce,
  shouldAnnounceSide,
  type EntryAlert,
} from "@/lib/alerts";
import { useEffect, useRef, useState } from "react";

type Props = {
  alerts: EntryAlert[];
  /** Paper-trade from this alert (buy/sell + stored TP/SL). */
  onTrade?: (alert: EntryAlert) => void;
  /** Fired once per new announceable alert (toast + お知らせ). */
  onAnnounce?: (alert: EntryAlert) => void;
};

function formatPx(n: number) {
  return n.toFixed(3);
}

function notifyBrowser(alert: EntryAlert) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    new Notification(`マネーゲーム — ${alert.labelJa}エントリー`, {
      body: `エントリー ${formatPx(alert.entryPrice)} / 利確 ${formatPx(alert.takeProfit)} / 損切 ${formatPx(alert.stopLoss)}（${alert.rewardR}R）`,
      tag: alert.id,
      silent: false,
    });
  } catch {
    // Safari / insecure context may throw
  }
}

export function EntryAlerts({ alerts, onTrade, onAnnounce }: Props) {
  const [toast, setToast] = useState<EntryAlert | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [notifState, setNotifState] = useState<
    "unsupported" | "default" | "denied" | "granted"
  >("unsupported");
  const seenRef = useRef<Set<string>>(new Set());
  const onAnnounceRef = useRef(onAnnounce);

  useEffect(() => {
    onAnnounceRef.current = onAnnounce;
  }, [onAnnounce]);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifState("unsupported");
      return;
    }
    setNotifState(Notification.permission);
  }, []);

  useEffect(() => {
    if (alerts.length === 0) return;
    const primary = alerts[0];
    if (seenRef.current.has(primary.id)) return;

    if (!shouldAnnounce(primary.id)) {
      seenRef.current.add(primary.id);
      return;
    }
    if (!shouldAnnounceSide(primary.side)) {
      seenRef.current.add(primary.id);
      return;
    }

    seenRef.current.add(primary.id);
    setToast(primary);
    notifyBrowser(primary);
    onAnnounceRef.current?.(primary);
    const t = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(t);
  }, [alerts]);

  const requestNotif = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifState(perm);
    } catch {
      setNotifState("denied");
    }
  };

  const primary = alerts[0] ?? null;

  return (
    <div className="entry-alerts" id="entry-alerts">
      {toast && (
        <div
          className={`entry-toast entry-toast--${toast.side}`}
          role="status"
          aria-live="polite"
        >
          <div className="entry-toast__head">
            <strong>{toast.labelJa}タイミング</strong>
            <button
              type="button"
              className="entry-toast__close"
              aria-label="閉じる"
              onClick={() => setToast(null)}
            >
              ×
            </button>
          </div>
          <p className="entry-toast__title">{toast.title}</p>
          <p className="entry-toast__levels">
            利確 {formatPx(toast.takeProfit)} · 損切 {formatPx(toast.stopLoss)} ·{" "}
            {toast.rewardR}R
          </p>
          <a className="entry-toast__link" href="#notices">
            お知らせを見る
          </a>
        </div>
      )}

      <div
        className={
          primary
            ? `entry-banner entry-banner--compact entry-banner--${primary.side}`
            : "entry-banner entry-banner--compact entry-banner--idle"
        }
        role="region"
        aria-label="いまのシグナル"
      >
        {!primary ? (
          <div className="entry-banner__idle entry-banner__idle--compact">
            <span className="entry-banner__kicker">いまのシグナル</span>
            <p>買い／売りタイミング待ち</p>
          </div>
        ) : (
          <article className="entry-banner__card entry-banner__card--compact">
            <div className="entry-banner__top">
              <span
                className={`entry-banner__side entry-banner__side--${primary.side}`}
              >
                {primary.labelJa}
              </span>
              <span className="entry-banner__strength">
                {(primary.strength * 100).toFixed(0)}%
              </span>
            </div>
            <h3 className="entry-banner__title">{primary.title}</h3>
            <p className="entry-banner__levels-inline">
              入 {formatPx(primary.entryPrice)}
              {" · "}
              利確 <span className="is-up">{formatPx(primary.takeProfit)}</span>
              {" · "}
              損切 <span className="is-down">{formatPx(primary.stopLoss)}</span>
              {" · "}
              {primary.rewardR}R
            </p>
            {onTrade && (
              <div className="entry-banner__actions">
                <button
                  type="button"
                  className={
                    primary.side === "long" ? "btn btn--buy" : "btn btn--sell"
                  }
                  data-testid="alert-trade"
                  onClick={() => onTrade(primary)}
                >
                  {primary.labelJa}でペーパー発注
                </button>
                <a className="btn btn--ghost btn--sm" href="#notices">
                  お知らせへ
                </a>
              </div>
            )}
            <button
              type="button"
              className="entry-banner__more"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}
            >
              {detailsOpen ? "詳細を隠す" : "理由・計算を見る"}
            </button>
            {detailsOpen && (
              <div className="entry-banner__details">
                <ul className="entry-banner__reasons">
                  {primary.reasons.map((r) => (
                    <li key={r.slice(0, 48)}>{r}</li>
                  ))}
                </ul>
                {notifState === "unsupported" ? null : notifState ===
                  "granted" ? (
                  <p className="entry-banner__notif">ブラウザ通知：オン</p>
                ) : notifState === "denied" ? (
                  <p className="entry-banner__notif">
                    ブラウザ通知は拒否されています
                  </p>
                ) : (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={requestNotif}
                  >
                    ブラウザ通知を許可
                  </button>
                )}
              </div>
            )}
          </article>
        )}
      </div>
    </div>
  );
}
