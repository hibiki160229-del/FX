"use client";

import { CollapsibleSection } from "@/components/CollapsibleSection";
import { fetchApiJson } from "@/lib/client/api-json";
import { useCallback, useEffect, useState } from "react";

type BrokerStatusPayload = {
  brokerLabelJa?: string;
  modeJa?: string;
  pair?: string;
  credentialsConfigured?: boolean;
  connection?: string;
  connectionJa?: string;
  accountIdMasked?: string | null;
  currency?: string | null;
  probedAt?: number | null;
  autoTrade?: {
    enabled?: boolean;
    lockedOff?: boolean;
    reasonJa?: string;
  };
  prefs?: {
    budgetJpy?: number;
    lotJpy?: number;
    pair?: string;
  };
  secretsHintJa?: string;
  ordersEnabled?: boolean;
  error?: string;
};

function formatYen(n: number) {
  try {
    return new Intl.NumberFormat("ja-JP", {
      style: "currency",
      currency: "JPY",
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `¥${Math.round(n).toLocaleString("ja-JP")}`;
  }
}

function formatProbedAt(ms: number) {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "Asia/Tokyo",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  }
}

function connectionTone(
  connection: string | undefined,
  configured: boolean | undefined,
): "ok" | "warn" | "bad" | "idle" {
  if (connection === "ok") return "ok";
  if (connection === "configured" || configured) return "warn";
  if (
    connection === "auth_failed" ||
    connection === "error" ||
    connection === "unreachable"
  ) {
    return "bad";
  }
  return "idle";
}

export function LiveBrokerSettings() {
  const [status, setStatus] = useState<BrokerStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (probe: boolean) => {
    if (probe) setBusy(true);
    else setLoading(true);
    setError(null);
    try {
      const path = probe
        ? "/api/broker/status"
        : "/api/broker/status?probe=0";
      const result = await fetchApiJson<BrokerStatusPayload>(path);
      if (!result.ok) {
        setError(
          result.reason === "auth_required"
            ? "サインインが必要です（プライベートアプリ）"
            : "本口座の状態を取得できませんでした",
        );
        return;
      }
      setStatus(result.data);
    } catch {
      setError("本口座の状態を取得できませんでした");
    } finally {
      setLoading(false);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const configured = !!status?.credentialsConfigured;
  const tone = connectionTone(status?.connection, configured);
  const autoOff = status?.autoTrade?.enabled !== true;
  const budget = status?.prefs?.budgetJpy ?? 200_000;
  const lot = status?.prefs?.lotJpy ?? 30_000;
  const summary = loading
    ? "読み込み中…"
    : error
      ? "状態取得エラー"
      : `${status?.brokerLabelJa ?? "OANDA"} · ${status?.modeJa ?? "本口座"} · 自動売買オフ`;

  return (
    <CollapsibleSection
      id="live-broker"
      title="本口座設定"
      summary={summary}
      defaultOpen={false}
      className="desk__fold"
      badge={
        <span
          className={`broker-badge broker-badge--${autoOff ? "off" : "on"}`}
        >
          自動売買オフ
        </span>
      }
    >
      <p className="desk__panel-lead">
        OANDA fxTrade
        本口座の接続準備です。シークレットは App Secrets
        経由のみ。自動発注はロックされたままです。
      </p>

      {error ? (
        <p className="broker-settings__error" role="status">
          {error}
        </p>
      ) : null}

      <dl className="broker-settings__grid">
        <div>
          <dt>ブローカー</dt>
          <dd>{status?.brokerLabelJa ?? "OANDA"}</dd>
        </div>
        <div>
          <dt>口座区分</dt>
          <dd>{status?.modeJa ?? "本口座"}</dd>
        </div>
        <div>
          <dt>ペア</dt>
          <dd>{status?.prefs?.pair ?? status?.pair ?? "USD/JPY"}</dd>
        </div>
        <div>
          <dt>予算目安</dt>
          <dd>{formatYen(budget)}</dd>
        </div>
        <div>
          <dt>1ロット換算</dt>
          <dd>{formatYen(lot)}</dd>
        </div>
        <div>
          <dt>接続</dt>
          <dd>
            <span className={`broker-settings__tone broker-settings__tone--${tone}`}>
              {loading
                ? "確認中…"
                : (status?.connectionJa ?? "—")}
            </span>
          </dd>
        </div>
        {status?.accountIdMasked ? (
          <div>
            <dt>口座ID</dt>
            <dd className="broker-settings__mono">{status.accountIdMasked}</dd>
          </div>
        ) : null}
        {status?.currency ? (
          <div>
            <dt>通貨</dt>
            <dd>{status.currency}</dd>
          </div>
        ) : null}
        {status?.probedAt ? (
          <div>
            <dt>確認時刻</dt>
            <dd>{formatProbedAt(status.probedAt)}（Asia/Tokyo）</dd>
          </div>
        ) : null}
      </dl>

      <div className="broker-settings__auto">
        <label className="broker-settings__switch">
          <input
            type="checkbox"
            checked={false}
            disabled
            readOnly
            aria-checked="false"
            aria-disabled="true"
          />
          <span>自動売買（実注文）</span>
        </label>
        <p className="broker-settings__auto-note">
          {status?.autoTrade?.reasonJa ??
            "自動売買は準備中です。本口座の接続設定のみ有効で、実注文はまだ出しません。"}
        </p>
      </div>

      {!configured ? (
        <div className="broker-settings__howto">
          <p>
            {status?.secretsHintJa ??
              "Cursor の App Secrets に OANDA_LIVE_API_TOKEN と OANDA_LIVE_ACCOUNT_ID を追加してください。チャットに貼らないでください。"}
          </p>
          <ol>
            <li>OANDA fxTrade（本口座）→ Manage API Access でトークン発行</li>
            <li>口座 ID を控える</li>
            <li>
              <a
                href="https://cursor.com/dashboard/apps/security/secrets"
                target="_blank"
                rel="noreferrer"
              >
                Apps → App Secrets
              </a>
              で{" "}
              <code>OANDA_LIVE_API_TOKEN</code> と{" "}
              <code>OANDA_LIVE_ACCOUNT_ID</code> を設定
            </li>
            <li>値が反映されたら下の「接続を再確認」を押す</li>
          </ol>
        </div>
      ) : (
        <p className="broker-settings__ready">
          シークレットは設定済みです。お知らせ側の固定仮損益を先に見守り、実自動売買は別途オンにします。
        </p>
      )}

      <div className="broker-settings__actions">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => void load(true)}
          disabled={busy || loading}
        >
          {busy ? "確認中…" : "接続を再確認"}
        </button>
      </div>
    </CollapsibleSection>
  );
}
