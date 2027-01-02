// Money Game demo trader. Trades USD/JPY on MT5 DEMO accounts only.
// Every order goes through SendDemo(), which refuses any non-demo account.
#property version "1.00"
#property description "Money Game demo auto trading (demo accounts only)"

#define DEMO_URL "__DEMO_URL__"
#define DEMO_KEY "__DEMO_KEY__"

// Fixed limits. The server can ask for less, never more.
#define SYM "USDJPY"
#define MAGIC 20270103
#define PIP 0.01
#define MAX_UNITS 30000.0
#define BUDGET_JPY 200000.0
#define RISK_JPY 3000.0
#define DAILY_LOSS_JPY 6000.0
#define MAX_LEVERAGE 25.0
#define MAX_POSITIONS 1
#define MAX_TRADES_DAY 10
#define COOLDOWN_SEC 300
#define MAX_AGE_SEC 90
#define MAX_DRIFT_PIPS 3.0
#define MAX_SPREAD_PIPS 1.0
#define MAX_SLIP_PIPS 1.0
#define MIN_STOP_PIPS 2.9
#define MAX_STOP_PIPS 100.5
#define POLL_SEC 10

string g_result = "";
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

// Yen per one unit of account currency.
double JpyPerCcy()
{
   if(AccountInfoString(ACCOUNT_CURRENCY) == "JPY") return 1.0;
   double tick = SymbolInfoDouble(SYM, SYMBOL_TRADE_TICK_SIZE);
   double value = SymbolInfoDouble(SYM, SYMBOL_TRADE_TICK_VALUE);
   double contract = SymbolInfoDouble(SYM, SYMBOL_TRADE_CONTRACT_SIZE);
   if(tick <= 0 || value <= 0 || contract <= 0) return 0;
   return tick * contract / value;
}

// ---- Account bookkeeping ---------------------------------------------

bool Mine(int i)
{
   return PositionGetTicket(i) > 0 && PositionGetInteger(POSITION_MAGIC) == MAGIC;
}

int MyPositions()
{
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--) if(Mine(i)) n++;
   return n;
}

// Any USD/JPY exposure counts toward the limit, including manual trades.
int Exposure()
{
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(PositionGetTicket(i) > 0 && (PositionGetString(POSITION_SYMBOL) == SYM || PositionGetInteger(POSITION_MAGIC) == MAGIC)) n++;
   for(int i = OrdersTotal() - 1; i >= 0; i--)
      if(OrderGetTicket(i) > 0 && OrderGetString(ORDER_SYMBOL) == SYM) n++;
   return n;
}

// Start of the JST day, in broker server time.
datetime DayStart()
{
   long gmt = (long)TimeGMT();
   long jst = gmt + 9 * 3600;
   long sinceMidnight = jst % 86400;
   return (datetime)((long)TimeTradeServer() - sinceMidnight);
}

bool DayStats(double &pnlJpy, int &trades, datetime &lastOpen)
{
   pnlJpy = 0; trades = 0; lastOpen = 0;
   double fx = JpyPerCcy();
   if(fx <= 0) return false;
   datetime start = DayStart();
   if(!HistorySelect(start - COOLDOWN_SEC, TimeTradeServer() + 86400)) return false;
   double pnl = 0;
   for(int i = 0; i < HistoryDealsTotal(); i++)
   {
      ulong d = HistoryDealGetTicket(i);
      if(d == 0 || HistoryDealGetInteger(d, DEAL_MAGIC) != MAGIC) continue;
      datetime t = (datetime)HistoryDealGetInteger(d, DEAL_TIME);
      bool in = HistoryDealGetInteger(d, DEAL_ENTRY) == DEAL_ENTRY_IN;
      if(in && t > lastOpen) lastOpen = t;
      if(t < start) continue;
      if(in) trades++;
      pnl += HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_SWAP) +
         HistoryDealGetDouble(d, DEAL_COMMISSION) + HistoryDealGetDouble(d, DEAL_FEE);
   }
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(Mine(i)) pnl += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
   pnlJpy = pnl * fx;
   return true;
}

bool Seen(string id)
{
   if(GlobalVariableCheck("mgd_" + id)) return true;
   if(!HistorySelect(TimeTradeServer() - 7 * 86400, TimeTradeServer() + 86400)) return true;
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
   req.deviation = (ulong)MathRound(MAX_SLIP_PIPS * PIP / SymbolInfoDouble(SYM, SYMBOL_POINT));
   req.type_filling = Filling();
}

void CloseAll()
{
   if(!IsDemo()) return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(!Mine(i) || PositionGetString(POSITION_SYMBOL) != SYM) continue;
      ulong ticket = (ulong)PositionGetInteger(POSITION_TICKET);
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
}

double LotsFor(double units, double price, double risk)
{
   double contract = SymbolInfoDouble(SYM, SYMBOL_TRADE_CONTRACT_SIZE);
   double step = SymbolInfoDouble(SYM, SYMBOL_VOLUME_STEP);
   double lo = SymbolInfoDouble(SYM, SYMBOL_VOLUME_MIN);
   double hi = SymbolInfoDouble(SYM, SYMBOL_VOLUME_MAX);
   if(contract <= 0 || step <= 0 || risk <= 0) return 0;
   double u = MathMin(MathMin(units, MAX_UNITS), MathMin(RISK_JPY / risk, BUDGET_JPY * MAX_LEVERAGE / price));
   double lots = MathFloor(u / contract / step + 1e-6) * step;
   lots = NormalizeDouble(MathMin(lots, hi), 2);
   return lots + 1e-9 < lo ? 0 : lots;
}

string Execute(string body, ulong receivedMs, double &lots, double &fill)
{
   lots = 0; fill = 0;
   if(!IsDemo()) return "not_demo";
   if(!TradeAllowed()) return "trade_off";
   string id = Field(body, "id");
   string side = Field(body, "side");
   double entry = StringToDouble(Field(body, "entry"));
   double sl = StringToDouble(Field(body, "sl"));
   double tp = StringToDouble(Field(body, "tp"));
   double units = StringToDouble(Field(body, "units"));
   double ttl = MathMin(StringToDouble(Field(body, "ttl")), MAX_AGE_SEC);
   bool buy = side == "buy";
   if(!ValidId(id) || Field(body, "symbol") != SYM || (!buy && side != "sell")) return "invalid";
   if(entry <= 0 || sl <= 0 || tp <= 0 || units <= 0) return "invalid";
   double dir = buy ? 1 : -1;
   double planRisk = (entry - sl) * dir;
   if(planRisk < MIN_STOP_PIPS * PIP || planRisk > MAX_STOP_PIPS * PIP || (tp - entry) * dir <= 0) return "invalid";
   if(ttl - (GetTickCount64() - receivedMs) / 1000.0 <= 0) return "stale";
   if(Seen(id)) return "duplicate";
   GlobalVariableSet("mgd_" + id, (double)TimeLocal());
   GlobalVariablesFlush();

   if(Exposure() >= MAX_POSITIONS) return "max_positions";
   double pnl; int trades; datetime lastOpen;
   if(!DayStats(pnl, trades, lastOpen)) return "no_quote";
   if(pnl <= -DAILY_LOSS_JPY) return "daily_loss";
   if(trades >= MAX_TRADES_DAY) return "daily_count";
   if(lastOpen > 0 && TimeTradeServer() - lastOpen < COOLDOWN_SEC) return "cooldown";

   MqlTick t;
   if(!SymbolInfoTick(SYM, t) || t.bid <= 0 || t.ask <= 0 || TimeTradeServer() - t.time > 60) return "no_quote";
   if(t.ask - t.bid > MAX_SPREAD_PIPS * PIP + 1e-7) return "spread";
   double price = buy ? t.ask : t.bid;
   double drift = MathAbs(price - entry);
   if(drift > MathMin(MAX_DRIFT_PIPS * PIP, planRisk / 2) + 1e-7) return "drift";

   int digits = (int)SymbolInfoInteger(SYM, SYMBOL_DIGITS);
   sl = NormalizeDouble(sl, digits);
   tp = NormalizeDouble(tp, digits);
   double minGap = SymbolInfoInteger(SYM, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(SYM, SYMBOL_POINT);
   double exitSide = buy ? t.bid : t.ask;
   if((exitSide - sl) * dir <= minGap || (tp - exitSide) * dir <= minGap) return "invalid";

   double risk = (price - sl) * dir;
   lots = LotsFor(units, price, risk);
   if(lots <= 0) return "size";
   double worst = lots * SymbolInfoDouble(SYM, SYMBOL_TRADE_CONTRACT_SIZE) * risk;
   if(pnl - worst < -DAILY_LOSS_JPY) return "daily_loss";

   double margin = 0;
   if(!OrderCalcMargin(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, SYM, lots, price, margin) ||
      margin > AccountInfoDouble(ACCOUNT_MARGIN_FREE)) return "margin";

   MqlTradeRequest req;
   MqlTradeResult res;
   Prepare(req, buy, lots, t);
   req.sl = sl;
   req.tp = tp;
   req.comment = "mgd " + id;
   if(!SendDemo(req, res))
   {
      Print("Money Game: order rejected ", res.retcode, " ", res.comment);
      return IsDemo() ? "broker" : "not_demo";
   }
   fill = res.price > 0 ? res.price : price;
   if(res.volume > 0) lots = res.volume;

   // Confirm the broker holds both stops.
   for(int tries = 0; tries < 10; tries++)
   {
      for(int i = PositionsTotal() - 1; i >= 0; i--)
      {
         if(!Mine(i)) continue;
         if(PositionGetDouble(POSITION_SL) > 0 && PositionGetDouble(POSITION_TP) > 0) return "";
         CloseAll();
         return "no_stops";
      }
      Sleep(200);
   }
   return "";
}

// ---- Server sync -----------------------------------------------------

string StateName(double pnl)
{
   if(!Online()) return "offline";
   if(!IsDemo()) return "not_demo";
   if(!SymbolOk()) return "no_symbol";
   if(pnl <= -DAILY_LOSS_JPY) return "daily_loss";
   if(!TradeAllowed()) return "trade_off";
   return "ready";
}

void Show(string s)
{
   Comment("マネーゲーム デモ: " + s + (g_last == "" ? "" : "\n" + g_last));
}

void Sync()
{
   double pnl = 0; int trades = 0; datetime lastOpen = 0;
   int positions = 0;
   string tag = "";
   string masked = "";
   if(Online())
   {
      tag = AccountTag();
      string login = IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN));
      int len = StringLen(login);
      if(len > 4) masked = StringSubstr(login, 0, 2) + "..." + StringSubstr(login, len - 2);
   }
   if(IsDemo() && SymbolOk())
   {
      DayStats(pnl, trades, lastOpen);
      if(pnl <= -DAILY_LOSS_JPY) CloseAll();
      positions = MyPositions();
   }
   string state = StateName(pnl);
   string body = "{\"mode\":\"" + ModeName() + "\",\"account\":\"" + tag + "\",\"login\":\"" + masked +
      "\",\"server\":\"" + Clean(AccountInfoString(ACCOUNT_SERVER)) + "\",\"state\":\"" + state +
      "\",\"positions\":" + IntegerToString(positions) + ",\"dayPnl\":" + DoubleToString(pnl, 0) +
      (g_result == "" ? "" : ",\"result\":" + g_result) + "}";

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
      return;
   }
   string text = CharArrayToString(reply, 0, WHOLE_ARRAY, CP_UTF8);
   if(Field(text, "end") != "1") { Show("応答を読めませんでした"); return; }
   g_result = "";

   if(Field(text, "close") == "1") CloseAll();
   bool enabled = Field(text, "enabled") == "1";
   string id = Field(text, "id");
   if(enabled && ValidId(id))
   {
      double lots, fill;
      string err = Execute(text, asked, lots, fill);
      g_result = "{\"id\":\"" + id + "\",\"ok\":" + (err == "" ? "true" : "false") + ",\"reason\":\"" + err +
         "\",\"lots\":" + DoubleToString(lots, 2) + ",\"price\":" + DoubleToString(fill, 3) + "}";
      g_last = err == "" ? "注文しました（" + DoubleToString(lots, 2) + " ロット）" : "見送り: " + err;
      Print("Money Game: ", id, " ", err == "" ? "filled" : err);
   }

   if(state == "offline" || state == "not_demo") Show("デモ口座にログインしてください（本番口座では動きません）");
   else if(state == "no_symbol") Show("USDJPY が見つかりません");
   else if(state == "daily_loss") Show("今日の損失上限に達したので停止中");
   else if(state == "trade_off") Show("上の「アルゴリズム取引」をオンにしてください");
   else if(enabled) Show("自動売買オン　今日の損益 " + DoubleToString(pnl, 0) + " 円");
   else Show("接続中（自動売買オフ）。デスクで開始できます");
}

int OnInit()
{
   if(MQLInfoInteger(MQL_TESTER)) return INIT_FAILED;
   GlobalVariablesDeleteAll("mgd_", TimeLocal() - 7 * 86400);
   EventSetTimer(POLL_SEC);
   Sync();
   return INIT_SUCCEEDED;
}

void OnTimer() { Sync(); }

void OnDeinit(const int reason)
{
   EventKillTimer();
   Comment("");
}
