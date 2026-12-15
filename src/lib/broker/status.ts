/**
 * Read-only broker status / connection probe for active demo|live mode.
 * Never places orders.
 */

import {
  autoTradeBlockReasonJa,
  isAutoTradeEnabled,
  isDemoBrokerConfigured,
  isLiveBrokerConfigured,
  LIVE_BROKER_ID,
  LIVE_BROKER_LABEL_JA,
  LIVE_INSTRUMENT,
  LIVE_PAIR_LABEL,
  liveBudgetJpy,
  liveLotJpy,
  maskAccountId,
  oandaBrokerAuthHeaders,
} from "./config";
import {
  executionBackend,
  isMt5BridgeTokenConfigured,
  mt5DefaultVolume,
  mt5ServerLabel,
} from "./mt5-config";
import {
  countIntentsByStatus,
  isMt5BridgeHeartbeatFresh,
  loadMt5BridgeState,
  type Mt5BridgeState,
} from "./mt5-intents";
import {
  brokerModeJa,
  loadBrokerAccountMode,
  resolveActiveBrokerEndpoint,
  type BrokerAccountMode,
} from "./mode";

export type LiveBrokerConnection =
  | "ok"
  | "configured"
  | "missing_secrets"
  | "auth_failed"
  | "error"
  | "unreachable";

export type ModeSlotStatus = {
  mode: BrokerAccountMode;
  modeJa: "デモ口座" | "本口座";
  credentialsConfigured: boolean;
  accountIdMasked: string | null;
  secretsEnvJa: string;
};

export type LiveBrokerStatus = {
  broker: typeof LIVE_BROKER_ID;
  brokerLabelJa: typeof LIVE_BROKER_LABEL_JA;
  /** Active durable mode (demo preferred by default). */
  mode: BrokerAccountMode;
  modeJa: "デモ口座" | "本口座";
  modeUpdatedAtMs: number | null;
  pair: typeof LIVE_PAIR_LABEL;
  instrument: typeof LIVE_INSTRUMENT;
  credentialsConfigured: boolean;
  connection: LiveBrokerConnection;
  connectionJa: string;
  accountIdMasked: string | null;
  currency: string | null;
  /** Read-only probe timestamp (ms). Null when not probed. */
  probedAt: number | null;
  autoTrade: {
    enabled: boolean;
    lockedOff: true;
    reasonJa: string;
  };
  prefs: {
    budgetJpy: number;
    lotJpy: number;
    pair: typeof LIVE_PAIR_LABEL;
  };
  secretsHintJa: string;
  /** Both credential slots (demo + live) for the UI switch. */
  accounts: {
    demo: ModeSlotStatus;
    live: ModeSlotStatus;
  };
  /** Preferred live execution path (MT5 bridge; REST optional later). */
  execution: {
    backend: "mt5_bridge" | "oanda_rest";
    backendJa: string;
    mt5: {
      bridgeTokenConfigured: boolean;
      serverLabel: string;
      defaultVolume: number;
      heartbeatFresh: boolean;
      state: Mt5BridgeState;
      intentCounts: {
        queued: number;
        claimed: number;
        acked: number;
        failed: number;
        cancelled: number;
      };
      secretsHintJa: string;
      setupHintJa: string;
    };
  };
};

type OandaAccountSummary = {
  account?: {
    id?: string;
    currency?: string;
  };
};

function connectionJa(c: LiveBrokerConnection): string {
  switch (c) {
    case "ok":
      return "接続確認OK（読み取りのみ・発注なし）";
    case "configured":
      return "シークレット設定済み（接続確認待ち）";
    case "missing_secrets":
      return "シークレット未設定";
    case "auth_failed":
      return "認証失敗（トークン／口座IDを確認）";
    case "unreachable":
      return "OANDA に到達できません";
    default:
      return "接続エラー";
  }
}

function slotStatus(mode: BrokerAccountMode): ModeSlotStatus {
  const ep = resolveActiveBrokerEndpoint(mode);
  return {
    mode,
    modeJa: brokerModeJa(mode),
    credentialsConfigured: ep.credentialsConfigured,
    accountIdMasked: ep.credentials
      ? maskAccountId(ep.credentials.accountId)
      : null,
    secretsEnvJa:
      mode === "live"
        ? "OANDA_LIVE_API_TOKEN / OANDA_LIVE_ACCOUNT_ID"
        : "OANDA_API_TOKEN / OANDA_ACCOUNT_ID",
  };
}

async function buildExecutionStatus(): Promise<LiveBrokerStatus["execution"]> {
  const backend = executionBackend();
  const state = await loadMt5BridgeState();
  const intentCounts = await countIntentsByStatus();
  return {
    backend,
    backendJa:
      backend === "mt5_bridge"
        ? "MT5 Python ブリッジ（推奨）"
        : "OANDA REST（任意・Gold必要）",
    mt5: {
      bridgeTokenConfigured: isMt5BridgeTokenConfigured(),
      serverLabel: state.mt5Server?.trim() || mt5ServerLabel(),
      defaultVolume: mt5DefaultVolume(),
      heartbeatFresh: isMt5BridgeHeartbeatFresh(state),
      state,
      intentCounts,
      secretsHintJa:
        "Cursor の App Secrets に MT5_BRIDGE_TOKEN を追加し、同じ値を Windows/VPS のブリッジ設定に入れてください。チャットに貼らないでください。",
      setupHintJa:
        "OANDA マイページで東京サーバー MT5 スタンダードを作成 → Windows に MT5 を入れてログイン → bridge/mt5 の Python を起動。自動発注はハードオフのままです。",
    },
  };
}

/**
 * Build status without upstream call (secrets presence + prefs + auto-trade off).
 */
export async function liveBrokerStatusLocal(): Promise<LiveBrokerStatus> {
  const { mode, updatedAtMs } = await loadBrokerAccountMode();
  const ep = resolveActiveBrokerEndpoint(mode);
  const connection: LiveBrokerConnection = ep.credentialsConfigured
    ? "configured"
    : "missing_secrets";
  const execution = await buildExecutionStatus();
  return {
    broker: LIVE_BROKER_ID,
    brokerLabelJa: LIVE_BROKER_LABEL_JA,
    mode,
    modeJa: ep.modeJa,
    modeUpdatedAtMs: updatedAtMs,
    pair: LIVE_PAIR_LABEL,
    instrument: LIVE_INSTRUMENT,
    credentialsConfigured: ep.credentialsConfigured,
    connection,
    connectionJa: connectionJa(connection),
    accountIdMasked: ep.credentials
      ? maskAccountId(ep.credentials.accountId)
      : null,
    currency: null,
    probedAt: null,
    autoTrade: {
      enabled: isAutoTradeEnabled(),
      lockedOff: true,
      reasonJa: autoTradeBlockReasonJa(),
    },
    prefs: {
      budgetJpy: liveBudgetJpy(),
      lotJpy: liveLotJpy(),
      pair: LIVE_PAIR_LABEL,
    },
    secretsHintJa: ep.secretsHintJa,
    accounts: {
      demo: slotStatus("demo"),
      live: slotStatus("live"),
    },
    execution,
  };
}

/**
 * Probe OANDA account summary (GET) for the active mode — read-only.
 * Demo → fxpractice; live → fxtrade. Does not return balances/NAV.
 */
export async function probeLiveBrokerStatus(opts?: {
  signal?: AbortSignal;
}): Promise<LiveBrokerStatus> {
  const base = await liveBrokerStatusLocal();
  const ep = resolveActiveBrokerEndpoint(base.mode);
  const creds = ep.credentials;
  if (!creds) {
    return {
      ...base,
      connection: "missing_secrets",
      connectionJa: connectionJa("missing_secrets"),
      probedAt: Date.now(),
    };
  }

  const url = `${ep.apiHost}/v3/accounts/${encodeURIComponent(creds.accountId)}/summary`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: oandaBrokerAuthHeaders(creds.token),
      cache: "no-store",
      signal: opts?.signal,
    });
  } catch {
    return {
      ...base,
      connection: "unreachable",
      connectionJa: connectionJa("unreachable"),
      probedAt: Date.now(),
    };
  }

  if (res.status === 401 || res.status === 403) {
    return {
      ...base,
      connection: "auth_failed",
      connectionJa: connectionJa("auth_failed"),
      probedAt: Date.now(),
    };
  }

  if (!res.ok) {
    return {
      ...base,
      connection: "error",
      connectionJa: connectionJa("error"),
      probedAt: Date.now(),
    };
  }

  let currency: string | null = null;
  try {
    const json = (await res.json()) as OandaAccountSummary;
    const c = json.account?.currency?.trim();
    currency = c || null;
  } catch {
    // ignore body parse — HTTP ok is enough for "linked"
  }

  return {
    ...base,
    connection: "ok",
    connectionJa: connectionJa("ok"),
    currency,
    probedAt: Date.now(),
  };
}

/** Convenience for tests / diagnostics — both slots without durable load. */
export function credentialSlotsConfigured(): {
  demo: boolean;
  live: boolean;
} {
  return {
    demo: isDemoBrokerConfigured(),
    live: isLiveBrokerConfigured(),
  };
}
