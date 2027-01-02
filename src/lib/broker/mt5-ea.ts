/** Accepts only a bare https origin for embedding in MQL5. */
export function mt5EaOrigin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^https:\/\/[a-z0-9.-]{1,200}$/.test(value) ? value : null;
}

/**
 * MQL5 program that runs inside the logged-in terminal, so OTP accounts work.
 * It only reports that the terminal is connected and contains no trading calls.
 */
export function buildMt5Ea(origin: string, token: string): string {
  if (!mt5EaOrigin(origin) || !/^[0-9a-f]{64}$/.test(token)) throw new Error("invalid EA input");
  return `// Money Game MT5 bridge. Reports connection status only. Places no orders.
#property version "2.00"
#property description "Money Game bridge (status only, no orders)"

#define BRIDGE_URL "${origin}"
#define BRIDGE_KEY "${token}"

string Clean(string s)
{
   StringReplace(s, "\\\\", "");
   StringReplace(s, "\\"", "");
   return s;
}

void SendHeartbeat()
{
   bool online = TerminalInfoInteger(TERMINAL_CONNECTED) != 0;
   string login = IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN));
   int len = StringLen(login);
   // Only the first and last two digits leave this PC.
   string masked = len > 4 ? StringSubstr(login, 0, 2) + "..." + StringSubstr(login, len - 2) : "";
   string body = "{\\"bridgeVersion\\":\\"ea-2.0\\",\\"mt5Login\\":\\"" + masked +
      "\\",\\"mt5Server\\":\\"" + Clean(AccountInfoString(ACCOUNT_SERVER)) +
      "\\",\\"connected\\":" + (online ? "true" : "false") + "}";

   char data[];
   char result[];
   string replyHeaders;
   int size = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, size - 1);
   string headers = "Content-Type: application/json\\r\\nx-mt5-bridge-token: " + BRIDGE_KEY + "\\r\\n";

   ResetLastError();
   int code = WebRequest("POST", BRIDGE_URL + "/api/broker/mt5/heartbeat", headers, 10000, data, result, replyHeaders);
   string status;
   if(code == 200)
      status = online ? "マネーゲーム: 接続中（発注はオフ）" : "マネーゲーム: MT5 にログインしてください";
   else if(code == 401)
      status = "マネーゲーム: このファイルは無効です。デスクから取り直してください";
   else if(code == -1 && GetLastError() == 4014)
      status = "マネーゲーム: ツール > オプション で WebRequest に " + BRIDGE_URL + " を追加してください";
   else
      status = "マネーゲーム: 通信できません（" + IntegerToString(code == -1 ? GetLastError() : code) + "）。30秒後に再試行します";
   Comment(status);
   if(code != 200) Print(status);
}

int OnInit()
{
   if(MQLInfoInteger(MQL_TESTER)) return INIT_FAILED;
   EventSetTimer(30);
   SendHeartbeat();
   return INIT_SUCCEEDED;
}

void OnTimer()
{
   SendHeartbeat();
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Comment("");
}
`.replace(/\n/g, "\r\n");
}
