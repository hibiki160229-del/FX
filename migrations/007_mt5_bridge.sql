-- MT5 Python bridge: durable trade intents + bridge heartbeat.
-- Auto-trade stays hard-off until an explicit later enable; intents are not
-- enqueued while AUTO_TRADE_HARD_OFF is true in app code.

create table if not exists mt5_trade_intents (
  id text primary key,
  action text not null check (action in ('place_market', 'cancel', 'close')),
  side text check (side is null or side in ('buy', 'sell')),
  symbol text not null default 'USDJPY',
  volume double precision,
  take_profit double precision,
  stop_loss double precision,
  ticket text,
  status text not null check (
    status in ('queued', 'claimed', 'acked', 'failed', 'cancelled')
  ),
  bridge_note text,
  mt5_order_id text,
  created_at_ms bigint not null,
  updated_at_ms bigint not null,
  claimed_at_ms bigint,
  acked_at_ms bigint
);

create index if not exists mt5_trade_intents_status_created_idx
  on mt5_trade_intents (status, created_at_ms);

create table if not exists mt5_bridge_state (
  id text primary key check (id = 'default'),
  last_heartbeat_ms bigint,
  bridge_version text,
  mt5_login_masked text,
  mt5_server text,
  connected boolean not null default false,
  note_ja text,
  updated_at_ms bigint not null
);
