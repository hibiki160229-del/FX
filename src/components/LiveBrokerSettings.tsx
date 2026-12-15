"use client";

import { CollapsibleSection } from "@/components/CollapsibleSection";
import { fetchApiJson } from "@/lib/client/api-json";
import { useCallback, useEffect, useState } from "react";

type ModeSlot = {
  mode?: "demo" | "live";
  modeJa?: string;
  credentialsConfigured?: boolean;
  accountIdMasked?: string | null;
  secretsEnvJa?: string;
};

type BrokerStatusPayload = {
  brokerLabelJa?: string;
  mode?: "demo" | "live";
  modeJa?: string;
  modeUpdatedAtMs?: number | null;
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
  accounts?: {
    demo?: ModeSlot;
    live?: ModeSlot;
  };
  ordersEnabled?: boolean;
  error?: string;
  execution?: {
    backend?: "mt5_bridge" | "oanda_rest";
    backendJa?: string;
    mt5?: {
      bridgeTokenConfigured?: boolean;
      serverLabel?: string;
      defaultVolume?: number;
      heartbeatFresh?: boolean;
      state?: {
        lastHeartbeatMs?: number | null;
        bridgeVersion?: string | null;
        mt5LoginMasked?: string | null;
        mt5Server?: string | null;
        connected?: boolean;
        noteJa?: string | null;
      };
      intentCounts?: {
        queued?: number;
        claimed?: number;
        acked?: number;
        failed?: number;
      };
      secretsHintJa?: string;
      setupHintJa?: string;
    };
  };
};

type ModePutResponse = {
  ok?: boolean;
  mode?: "demo" | "live";
  modeJa?: string;
  noteJa?: string;
  status?: BrokerStatusPayload;
  error?: string;
  messageJa?: string;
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
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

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
            : "口座の状態を取得できませんでした",
        );
        return;
      }
      setStatus(result.data);
    } catch {
      setError("口座の状態を取得できませんでした");
    } finally {
      setLoading(false);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const activeMode: "demo" | "live" = status?.mode === "live" ? "live" : "demo";

  const switchMode = useCallback(
    async (next: "demo" | "live") => {
      if (next === activeMode || switching || loading) return;
      setSwitching(true);
      setError(null);
      setNote(null);
      try {
        const result = await fetchApiJson<ModePutResponse>("/api/broker/mode", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: next, probe: true }),
        });
        if (!result.ok) {
          setError(
            result.reason === "auth_required"
              ? "サインインが必要です（プライベートアプリ）"
              : "口座モードを保存できませんでした",
          );
          return;
        }
        if (result.data.error) {
          setError(result.data.messageJa ?? "口座モードが不正です");
          return;
        }
        if (result.data.status) {
          setStatus(result.data.status);
        } else {
          await load(true);
        }
        setNote(
          result.data.noteJa ??
            "口座モードを保存しました。自動売買はオフのままです。",
        );
      } catch {
        setError("口座モードを保存できませんでした");
      } finally {
        setSwitching(false);
      }
    },
    [activeMode, switching, loading, load],
  );

  const configured = !!status?.credentialsConfigured;
  const tone = connectionTone(status?.connection, configured);
  const autoOff = status?.autoTrade?.enabled !== true;
  const budget = status?.prefs?.budgetJpy ?? 200_000;
  const lot = status?.prefs?.lotJpy ?? 30_000;
  const demoSlot = status?.accounts?.demo;
  const liveSlot = status?.accounts?.live;
  const mt5 = status?.execution?.mt5;
  const mt5Fresh = !!mt5?.heartbeatFresh;
  const mt5TokenOk = !!mt5?.bridgeTokenConfigured;
  const summary = loading
    ? "読み込み中…"
    : error
      ? "状態取得エラー"
      : `MT5ブリッジ · ${status?.modeJa ?? "デモ口座"} · 自動売買オフ`;

  return (
    <CollapsibleSection
      id="live-broker"
      title="口座モード（デモ／本口座）"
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
        自動売買の本線は OANDA JP の MT5標準API（Python ブリッジ）です。REST
        は任意の予備。切替・接続準備のみ有効で、自動発注はロックされたままです。
      </p>

      <div className="broker-settings__mt5">
        <h3 className="broker-settings__mt5-title">MT5 ブリッジ接続</h3>
        <p className="broker-settings__mt5-lead">
          {mt5?.setupHintJa ??
            "東京サーバー MT5 スタンダード＋ Windows/VPS の Python ブリッジ。Gold 不要。"}
        </p>
        <dl className="broker-settings__grid">
          <div>
            <dt>実行経路</dt>
            <dd>{status?.execution?.backendJa ?? "MT5 Python ブリッジ"}</dd>
          </div>
          <div>
            <dt>ブリッジトークン</dt>
            <dd>
              <span
                className={`broker-settings__tone broker-settings__tone--${mt5TokenOk ? "ok" : "warn"}`}
              >
                {mt5TokenOk ? "設定済" : "未設定"}
              </span>
            </dd>
          </div>
          <div>
            <dt>サーバー</dt>
            <dd className="broker-settings__mono">
              {mt5?.state?.mt5Server || mt5?.serverLabel || "OANDA-Japan-TY3"}
            </dd>
          </div>
          <div>
            <dt>既定ロット</dt>
            <dd>{mt5?.defaultVolume ?? 0.01}</dd>
          </div>
          <div>
            <dt>心拍</dt>
            <dd>
              <span
                className={`broker-settings__tone broker-settings__tone--${mt5Fresh ? "ok" : "idle"}`}
              >
                {mt5Fresh
                  ? "接続中（直近90秒以内）"
                  : mt5?.state?.lastHeartbeatMs
                    ? "心拍が古い／停止"
                    : "未受信"}
              </span>
            </dd>
          </div>
          {mt5?.state?.mt5LoginMasked ? (
            <div>
              <dt>MT5ログイン</dt>
              <dd className="broker-settings__mono">
                {mt5.state.mt5LoginMasked}
              </dd>
            </div>
          ) : null}
          {mt5?.state?.lastHeartbeatMs ? (
            <div>
              <dt>最終心拍</dt>
              <dd>{formatProbedAt(mt5.state.lastHeartbeatMs)}（Asia/Tokyo）</dd>
            </div>
          ) : null}
          {mt5?.state?.bridgeVersion ? (
            <div>
              <dt>ブリッジ版</dt>
              <dd>{mt5.state.bridgeVersion}</dd>
            </div>
          ) : null}
        </dl>
        {!mt5TokenOk ? (
          <div className="broker-settings__howto">
            <p>
              {mt5?.secretsHintJa ??
                "App Secrets に MT5_BRIDGE_TOKEN を追加し、Windows/VPS の bridge/mt5/config.env に同じ値を入れてください。"}
            </p>
            <ol>
              <li>OANDA マイページ → 東京サーバー MT5 FX スタンダード作成</li>
              <li>Windows に MT5 を入れ TY3 へログイン</li>
              <li>
                <a
                  href="https://cursor.com/dashboard/apps/security/secrets"
                  target="_blank"
                  rel="noreferrer"
                >
                  Apps → App Secrets
                </a>
                で <code>MT5_BRIDGE_TOKEN</code> を設定
              </li>
              <li>
                リポジトリの <code>bridge/mt5</code> で{" "}
                <code>pip install -r requirements.txt</code> →{" "}
                <code>python bridge.py</code>
              </li>
              <li>心拍が「接続中」になるまで待つ（自動発注はオフのまま）</li>
            </ol>
          </div>
        ) : (
          <p className="broker-settings__ready">
            {mt5Fresh
              ? "ブリッジ心拍を受信しています。実自動売買は別途オンにするまで出しません。"
              : "トークンは設定済みです。Windows/VPS で bridge.py を起動すると心拍が入ります。"}
          </p>
        )}
      </div>

      <div className="broker-settings__mode" role="group" aria-label="口座モード">
        <p className="broker-settings__mode-label">有効な口座</p>
        <div className="broker-settings__mode-toggle">
          <button
            type="button"
            className={`broker-settings__mode-btn${activeMode === "demo" ? " is-active" : ""}`}
            aria-pressed={activeMode === "demo"}
            disabled={switching || loading}
            onClick={() => void switchMode("demo")}
          >
            <span className="broker-settings__mode-title">デモ口座</span>
            <span className="broker-settings__mode-sub">
              {demoSlot?.credentialsConfigured
                ? `設定済 · ${demoSlot.accountIdMasked ?? "****"}`
                : "シークレット未設定"}
            </span>
          </button>
          <button
            type="button"
            className={`broker-settings__mode-btn${activeMode === "live" ? " is-active is-live" : ""}`}
            aria-pressed={activeMode === "live"}
            disabled={switching || loading}
            onClick={() => void switchMode("live")}
          >
            <span className="broker-settings__mode-title">本口座</span>
            <span className="broker-settings__mode-sub">
              {liveSlot?.credentialsConfigured
                ? `設定済 · ${liveSlot.accountIdMasked ?? "****"}`
                : "シークレット未設定"}
            </span>
          </button>
        </div>
        <p className="broker-settings__mode-note">
          {switching
            ? "保存中…"
            : activeMode === "live"
              ? "現在は本口座モードです。実注文はまだ出しません（自動売買オフ）。"
              : "現在はデモ口座モードです（推奨の開始位置）。"}
        </p>
      </div>

      {error ? (
        <p className="broker-settings__error" role="status">
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="broker-settings__ok" role="status">
          {note}
        </p>
      ) : null}

      <dl className="broker-settings__grid">
        <div>
          <dt>ブローカー</dt>
          <dd>{status?.brokerLabelJa ?? "OANDA"}</dd>
        </div>
        <div>
          <dt>有効モード</dt>
          <dd>{status?.modeJa ?? "デモ口座"}</dd>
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
          <dt>接続（有効口座）</dt>
          <dd>
            <span className={`broker-settings__tone broker-settings__tone--${tone}`}>
              {loading || switching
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

      <div className="broker-settings__slots">
        <div className="broker-settings__slot">
          <h4>デモ口座シークレット</h4>
          <p>
            <code>OANDA_API_TOKEN</code> / <code>OANDA_ACCOUNT_ID</code>
            {demoSlot?.credentialsConfigured ? " · 登録済" : " · 未設定"}
          </p>
        </div>
        <div className="broker-settings__slot">
          <h4>本口座シークレット</h4>
          <p>
            <code>OANDA_LIVE_API_TOKEN</code> /{" "}
            <code>OANDA_LIVE_ACCOUNT_ID</code>
            {liveSlot?.credentialsConfigured ? " · 登録済" : " · 未設定"}
          </p>
        </div>
      </div>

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
            "自動売買は準備中です。口座モード切替のみ有効で、実注文はまだ出しません。"}
        </p>
      </div>

      {!configured ? (
        <div className="broker-settings__howto">
          <p>
            {status?.secretsHintJa ??
              (activeMode === "live"
                ? "Cursor の App Secrets に OANDA_LIVE_API_TOKEN と OANDA_LIVE_ACCOUNT_ID を追加してください。チャットに貼らないでください。"
                : "Cursor の App Secrets に OANDA_API_TOKEN と OANDA_ACCOUNT_ID を追加してください。チャットに貼らないでください。")}
          </p>
          <ol>
            <li>
              OANDA{" "}
              {activeMode === "live"
                ? "fxTrade（本口座）"
                : "fxTrade Practice（デモ）"}{" "}
              → Manage API Access でトークン発行
            </li>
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
              {activeMode === "live" ? (
                <>
                  <code>OANDA_LIVE_API_TOKEN</code> と{" "}
                  <code>OANDA_LIVE_ACCOUNT_ID</code>
                </>
              ) : (
                <>
                  <code>OANDA_API_TOKEN</code> と <code>OANDA_ACCOUNT_ID</code>
                </>
              )}{" "}
              を設定
            </li>
            <li>値が反映されたら下の「接続を再確認」を押す</li>
          </ol>
        </div>
      ) : (
        <p className="broker-settings__ready">
          有効口座のシークレットは設定済みです。お知らせ側の固定仮損益を先に見守り、実自動売買は別途オンにします。
        </p>
      )}

      <div className="broker-settings__actions">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => void load(true)}
          disabled={busy || loading || switching}
        >
          {busy ? "確認中…" : "接続を再確認"}
        </button>
      </div>
    </CollapsibleSection>
  );
}
