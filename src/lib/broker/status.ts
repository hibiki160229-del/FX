/**
 * Read-only live broker status / connection probe.
 * Never places orders.
 */

import {
  getLiveOandaCredentials,
  isAutoTradeEnabled,
  isLiveBrokerConfigured,
  autoTradeBlockReasonJa,
  LIVE_BROKER_ID,
  LIVE_BROKER_LABEL_JA,
  LIVE_INSTRUMENT,
  LIVE_PAIR_LABEL,
  liveBudgetJpy,
  liveLotJpy,
  maskAccountId,
  OANDA_LIVE_API_HOST,
  oandaLiveAuthHeaders,
} from "./config";

export type LiveBrokerConnection =
  | "ok"
  | "configured"
  | "missing_secrets"
  | "auth_failed"
  | "error"
  | "unreachable";

export type LiveBrokerStatus = {
  broker: typeof LIVE_BROKER_ID;
  brokerLabelJa: typeof LIVE_BROKER_LABEL_JA;
  mode: "live";
  modeJa: "本口座";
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

/**
 * Build status without upstream call (secrets presence + prefs + auto-trade off).
 */
export function liveBrokerStatusLocal(): LiveBrokerStatus {
  const configured = isLiveBrokerConfigured();
  const creds = getLiveOandaCredentials();
  const connection: LiveBrokerConnection = configured
    ? "configured"
    : "missing_secrets";
  return {
    broker: LIVE_BROKER_ID,
    brokerLabelJa: LIVE_BROKER_LABEL_JA,
    mode: "live",
    modeJa: "本口座",
    pair: LIVE_PAIR_LABEL,
    instrument: LIVE_INSTRUMENT,
    credentialsConfigured: configured,
    connection,
    connectionJa: connectionJa(connection),
    accountIdMasked: creds ? maskAccountId(creds.accountId) : null,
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
    secretsHintJa:
      "Cursor の App Secrets に OANDA_LIVE_API_TOKEN と OANDA_LIVE_ACCOUNT_ID を追加してください。チャットに貼らないでください。",
  };
}

/**
 * Probe OANDA live account summary (GET) — read-only.
 * Does not return balances/NAV in the public status payload.
 */
export async function probeLiveBrokerStatus(opts?: {
  signal?: AbortSignal;
}): Promise<LiveBrokerStatus> {
  const base = liveBrokerStatusLocal();
  const creds = getLiveOandaCredentials();
  if (!creds) {
    return {
      ...base,
      connection: "missing_secrets",
      connectionJa: connectionJa("missing_secrets"),
      probedAt: Date.now(),
    };
  }

  const url = `${OANDA_LIVE_API_HOST}/v3/accounts/${encodeURIComponent(creds.accountId)}/summary`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: oandaLiveAuthHeaders(creds.token),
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
