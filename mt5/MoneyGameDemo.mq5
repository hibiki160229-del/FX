// Money Game demo trader. Mirrors the app's USD/JPY signals on MT5 DEMO accounts only.
// Every order goes through SendDemo(), which refuses any non-demo account.
#property version "1.10"
#property description "Money Game demo auto trading (demo accounts only)"

#define DEMO_URL "__DEMO_URL__"
#define DEMO_KEY "__DEMO_KEY__"

#define SYM "USDJPY"
#define MAGIC 20270103
#define LOTS 0.30
#define MAX_AGE_SEC 120
#define POLL_SEC 5

string g_results = "";
string g_last = "";

// ---- Demo gate -------------------------------------------------------

bool Online()
{
   return TerminalInfoInteger(TERMINAL_CONNECTED) != 0 && AccountInfoInteger(ACCOUNT_LOGIN) > 0 &&
      StringLen(AccountInfoString(ACCOUNT_SERVER)) > 0;
}

// Hardcoded. An unconnected terminal can report mode 0 (demo), so require a session.
bool IsDemo()
{
   if(!Online()) return false;
   if(AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO) return false;
   string server = AccountInfoString(ACCOUNT_SERVER);
   StringToLower(server);
   if(StringFind(server, "live") >= 0 || StringFind(server, "real") >= 0) return false;
   return true;
}

string ModeName()
{
   if(!Online()) return "offline";
   if(IsDemo()) return "demo";
   return AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_CONTEST ? "contest" : "real";
}

bool SendDemo(MqlTradeRequest &req, MqlTradeResult &res)
{
   ZeroMemory(res);
   if(!IsDemo() || req.symbol != SYM) return false;
   if(req.position == 0 && (req.sl <= 0 || req.tp <= 0)) return false;
   bool sent = OrderSend(req, res);
   return sent && (res.retcode == TRADE_RETCODE_DONE || res.retcode == TRADE_RETCODE_DONE_PARTIAL ||
      res.retcode == TRADE_RETCODE_PLACED);
}

// ---- Helpers ---------------------------------------------------------

string Clean(string s)
{
   string out = "";
   for(int i = 0; i < StringLen(s) && i < 60; i++)
   {
      ushort c = StringGetCharacter(s, i);
      if(c >= 32 && c < 127 && c != '"' && c != '\\') out += ShortToString(c);
   }
   return out;
}

string AccountTag()
{
   uchar src[], key[], dst[];
   string s = AccountInfoString(ACCOUNT_SERVER) + ":" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN));
   int n = StringToCharArray(s, src, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(src, n - 1);
   if(CryptEncode(CRYPT_HASH_SHA256, src, key, dst) <= 0) return "";
   string out = "";
   for(int i = 0; i < 16; i++) out += StringFormat("%02x", dst[i]);
   return out;
}

string Field(string body, string name)
{
   string lines[];
   int n = StringSplit(body, '\n', lines);
   string prefix = name + "=";
   for(int i = 0; i < n; i++)
      if(StringFind(lines[i], prefix) == 0) return StringSubstr(lines[i], StringLen(prefix));
   return "";
}

bool ValidId(string id)
{
   if(StringLen(id) != 20) return false;
   for(int i = 0; i < 20; i++)
      if(StringFind("0123456789abcdef", StringSubstr(id, i, 1)) < 0) return false;
   return true;
}

bool SymbolOk()
{
   return SymbolSelect(SYM, true) && SymbolInfoString(SYM, SYMBOL_CURRENCY_BASE) == "USD" &&
      SymbolInfoString(SYM, SYMBOL_CURRENCY_PROFIT) == "JPY";
}

bool TradeAllowed()
{
   return TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0 && MQLInfoInteger(MQL_TRADE_ALLOWED) != 0 &&
      AccountInfoInteger(ACCOUNT_TRADE_EXPERT) != 0 && AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) != 0;
}

ENUM_ORDER_TYPE_FILLING Filling()
{
   long f = SymbolInfoInteger(SYM, SYMBOL_FILLING_MODE);
   if((f & SYMBOL_FILLING_FOK) != 0) return ORDER_FILLING_FOK;
   if((f & SYMBOL_FILLING_IOC) != 0) return ORDER_FILLING_IOC;
   return ORDER_FILLING_RETURN;
}

// Separate positions per signal need a hedging account.
bool Hedging()
{
   return AccountInfoInteger(ACCOUNT_MARGIN_MODE) == ACCOUNT_MARGIN_MODE_RETAIL_HEDGING;
}

// ---- Account bookkeeping ---------------------------------------------

bool Mine(int i)
{
   return PositionGetTicket(i) > 0 && PositionGetInteger(POSITION_MAGIC) == MAGIC;
}

int MyPositions(string &list)
{
   int n = 0;
   list = "";
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(!Mine(i)) continue;
      list += (n > 0 ? "," : "") + "\"" + IntegerToString(PositionGetInteger(POSITION_TICKET)) + "\"";
      n++;
   }
   return n;
}

// Today's result in yen, for display only.
double DayPnl()
{
   double fx = 1.0;
   if(AccountInfoString(ACCOUNT_CURRENCY) != "JPY")
   {
      double value = SymbolInfoDouble(SYM, SYMBOL_TRADE_TICK_VALUE);
      if(value <= 0) return 0;
      fx = SymbolInfoDouble(SYM, SYMBOL_TRADE_TICK_SIZE) * SymbolInfoDouble(SYM, SYMBOL_TRADE_CONTRACT_SIZE) / value;
   }
   datetime start = (datetime)((long)TimeTradeServer() - ((long)TimeGMT() + 9 * 3600) % 86400);
   double pnl = 0;
   if(HistorySelect(start, TimeTradeServer() + 86400))
      for(int i = 0; i < HistoryDealsTotal(); i++)
      {
         ulong d = HistoryDealGetTicket(i);
         if(d == 0 || HistoryDealGetInteger(d, DEAL_MAGIC) != MAGIC) continue;
         pnl += HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_SWAP) +
            HistoryDealGetDouble(d, DEAL_COMMISSION) + HistoryDealGetDouble(d, DEAL_FEE);
      }
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(Mine(i)) pnl += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
   return pnl * fx;
}

bool Seen(string id)
{
   if(GlobalVariableCheck("mgd_" + id)) return true;
   if(HistorySelect(TimeTradeServer() - 86400, TimeTradeServer() + 86400))
      for(int i = 0; i < HistoryDealsTotal(); i++)
      {
         ulong d = HistoryDealGetTicket(i);
         if(d > 0 && HistoryDealGetInteger(d, DEAL_MAGIC) == MAGIC && StringFind(HistoryDealGetString(d, DEAL_COMMENT), id) >= 0)
            return true;
      }
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(Mine(i) && StringFind(PositionGetString(POSITION_COMMENT), id) >= 0) return true;
   return false;
}

// ---- Orders ----------------------------------------------------------

void Prepare(MqlTradeRequest &req, bool buy, double lots, MqlTick &t)
{
   ZeroMemory(req);
   req.action = TRADE_ACTION_DEAL;
   req.symbol = SYM;
   req.magic = MAGIC;
   req.volume = lots;
   req.type = buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   req.price = buy ? t.ask : t.bid;
   // Only used by brokers with instant execution; wide so market fills go through.
   req.deviation = (ulong)MathRound(0.5 / SymbolInfoDouble(SYM, SYMBOL_POINT));
   req.type_filling = Filling();
}

void CloseTicket(ulong ticket)
{
   if(!IsDemo() || !PositionSelectByTicket(ticket)) return;
   if(PositionGetInteger(POSITION_MAGIC) != MAGIC || PositionGetString(POSITION_SYMBOL) != SYM) return;
   bool buy = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY;
   double lots = PositionGetDouble(POSITION_VOLUME);
   MqlTick t;
   if(!SymbolInfoTick(SYM, t)) return;
   MqlTradeRequest req;
   MqlTradeResult res;
   Prepare(req, !buy, lots, t);
   req.position = ticket;
   req.comment = "mgd close";
   if(!SendDemo(req, res)) Print("Money Game: close failed ", res.retcode);
}

void CloseAll()
{
   if(!IsDemo()) return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(Mine(i)) CloseTicket((ulong)PositionGetInteger(POSITION_TICKET));
}

// fields: id,symbol,side,entry,sl,tp,ttl
string Execute(string &f[], ulong askedMs, ulong &ticket, double &fill)
{
   ticket = 0; fill = 0;
   if(!IsDemo()) return "not_demo";
   if(!Hedging()) return "netting";
   if(!TradeAllowed()) return "trade_off";
   if(!SymbolOk()) return "no_quote";
   string id = f[0];
   bool buy = f[2] == "buy";
   double entry = StringToDouble(f[3]);
   double sl = StringToDouble(f[4]);
   double tp = StringToDouble(f[5]);
   double ttl = MathMin(StringToDouble(f[6]), MAX_AGE_SEC);
   if(f[1] != SYM || (!buy && f[2] != "sell") || entry <= 0 || sl <= 0 || tp <= 0) return "invalid";
   double dir = buy ? 1 : -1;
   if((entry - sl) * dir <= 0 || (tp - entry) * dir <= 0) return "invalid";
   if(ttl - (GetTickCount64() - askedMs) / 1000.0 <= 0) return "stale";
   if(Seen(id)) return "duplicate";
   GlobalVariableSet("mgd_" + id, (double)TimeLocal());
   GlobalVariablesFlush();

   MqlTick t;
   if(!SymbolInfoTick(SYM, t) || t.bid <= 0 || t.ask <= 0 || TimeTradeServer() - t.time > 300) return "no_quote";
   int digits = (int)SymbolInfoInteger(SYM, SYMBOL_DIGITS);
   sl = NormalizeDouble(sl, digits);
   tp = NormalizeDouble(tp, digits);
   double exitSide = buy ? t.bid : t.ask;
   double slGap = (exitSide - sl) * dir;
   double tpGap = (tp - exitSide) * dir;
   if(slGap <= 0 || tpGap <= 0) return "passed";
   double minGap = SymbolInfoInteger(SYM, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(SYM, SYMBOL_POINT);
   if(minGap > 0 && (slGap < minGap || tpGap < minGap)) return "too_close";

   double price = buy ? t.ask : t.bid;
   double margin = 0;
   if(OrderCalcMargin(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, SYM, LOTS, price, margin) &&
      margin > AccountInfoDouble(ACCOUNT_MARGIN_FREE)) return "margin";

   MqlTradeRequest req;
   MqlTradeResult res;
   Prepare(req, buy, LOTS, t);
   req.sl = sl;
   req.tp = tp;
   req.comment = "mgd " + id;
   if(!SendDemo(req, res))
   {
      Print("Money Game: order rejected ", res.retcode, " ", res.comment);
      if(!IsDemo()) return "not_demo";
      if(res.retcode == TRADE_RETCODE_NO_MONEY) return "margin";
      if(res.retcode == TRADE_RETCODE_INVALID_STOPS) return "too_close";
      return "broker";
   }
   fill = res.price > 0 ? res.price : price;
   // On hedging accounts the position ticket equals the opening order ticket.
   ticket = res.order;
   for(int tries = 0; tries < 10; tries++)
   {
      if(PositionSelectByTicket(ticket))
      {
         if(PositionGetDouble(POSITION_SL) > 0 && PositionGetDouble(POSITION_TP) > 0) return "";
         CloseTicket(ticket);
         return "no_stops";
      }
      Sleep(200);
   }
   return "";
}

// ---- Server sync -----------------------------------------------------

string StateName()
{
   if(!Online()) return "offline";
   if(!IsDemo()) return "not_demo";
   if(!Hedging()) return "netting";
   if(!SymbolOk()) return "no_symbol";
   if(!TradeAllowed()) return "trade_off";
   return "ready";
}

void Show(string s)
{
   Comment("マネーゲーム デモ: " + s + (g_last == "" ? "" : "\n" + g_last));
}

// Returns true when results are waiting to be reported.
bool Sync()
{
   double pnl = 0;
   int positions = 0;
   string tag = "", masked = "", open = "";
   if(Online())
   {
      tag = AccountTag();
      string login = IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN));
      int len = StringLen(login);
      if(len > 4) masked = StringSubstr(login, 0, 2) + "..." + StringSubstr(login, len - 2);
   }
   if(IsDemo())
   {
      positions = MyPositions(open);
      if(SymbolOk()) pnl = DayPnl();
   }
   string state = StateName();
   string body = "{\"mode\":\"" + ModeName() + "\",\"account\":\"" + tag + "\",\"login\":\"" + masked +
      "\",\"server\":\"" + Clean(AccountInfoString(ACCOUNT_SERVER)) + "\",\"state\":\"" + state +
      "\",\"positions\":" + IntegerToString(positions) + ",\"open\":[" + open + "],\"dayPnl\":" + DoubleToString(pnl, 0) +
      ",\"results\":[" + g_results + "]}";

   char data[], reply[];
   string replyHeaders;
   int size = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, size - 1);
   string headers = "Content-Type: application/json\r\nx-mt5-demo-key: " + DEMO_KEY + "\r\n";
   ulong asked = GetTickCount64();
   ResetLastError();
   int code = WebRequest("POST", DEMO_URL + "/api/broker/mt5/demo", headers, 8000, data, reply, replyHeaders);
   if(code != 200)
   {
      if(code == 401) Show("このファイルは無効です。デスクから取り直してください");
      else if(code == -1 && GetLastError() == 4014) Show("Ctrl+O で WebRequest に " + DEMO_URL + " を追加してください");
      else Show("通信できません（" + IntegerToString(code == -1 ? GetLastError() : code) + "）。再試行します");
      return false;
   }
   string text = CharArrayToString(reply, 0, WHOLE_ARRAY, CP_UTF8);
   if(Field(text, "end") != "1") { Show("応答を読めませんでした"); return false; }
   g_results = "";

   if(Field(text, "close") == "1") CloseAll();
   bool enabled = Field(text, "enabled") == "1";
   string lines[];
   int n = StringSplit(text, '\n', lines);
   for(int i = 0; i < n; i++)
   {
      if(StringFind(lines[i], "exit=") == 0) CloseTicket((ulong)StringToInteger(StringSubstr(lines[i], 5)));
      if(!enabled || StringFind(lines[i], "order=") != 0) continue;
      string f[];
      if(StringSplit(StringSubstr(lines[i], 6), ',', f) != 7 || !ValidId(f[0])) continue;
      ulong ticket; double fill;
      string err = Execute(f, asked, ticket, fill);
      if(g_results != "") g_results += ",";
      g_results += "{\"id\":\"" + f[0] + "\",\"ok\":" + (err == "" ? "true" : "false") + ",\"reason\":\"" + err +
         "\",\"ticket\":\"" + IntegerToString((long)ticket) + "\",\"price\":" + DoubleToString(fill, 3) + "}";
      g_last = err == "" ? "注文しました（0.30 ロット）" : "見送り: " + err;
      Print("Money Game: ", f[0], " ", err == "" ? "filled" : err);
   }

   if(state == "offline" || state == "not_demo") Show("デモ口座にログインしてください（本番口座では動きません）");
   else if(state == "netting") Show("両建てできる口座が必要です");
   else if(state == "no_symbol") Show("USDJPY が見つかりません");
   else if(state == "trade_off") Show("上の「アルゴリズム取引」をオンにしてください");
   else if(enabled) Show("自動売買オン　保有 " + IntegerToString(positions) + " 件　今日の損益 " + DoubleToString(pnl, 0) + " 円");
   else Show("接続中（自動売買オフ）。デスクで開始できます");
   return g_results != "";
}

int OnInit()
{
   if(MQLInfoInteger(MQL_TESTER)) return INIT_FAILED;
   GlobalVariablesDeleteAll("mgd_", TimeLocal() - 7 * 86400);
   EventSetTimer(POLL_SEC);
   Sync();
   return INIT_SUCCEEDED;
}

void OnTimer()
{
   if(Sync()) Sync();
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Comment("");
}
