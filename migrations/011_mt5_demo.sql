-- Demo-account-only auto trading. Separate from the live intent queue.
create table if not exists mt5_demo_state (
  id text primary key check (id = 'default'),
  enabled boolean not null default false,
  close_all boolean not null default false,
  bound_account text,
  account_tag text,
  account_mode text,
  login_masked text,
  server text,
  ea_state text,
  positions integer not null default 0,
  day_pnl_jpy double precision not null default 0,
  last_seen_ms bigint not null default 0,
  last_order_ms bigint not null default 0
);
insert into mt5_demo_state (id) values ('default') on conflict (id) do nothing;

create table if not exists mt5_demo_orders (
  id text primary key,
  side text not null check (side in ('buy', 'sell')),
  entry double precision not null,
  stop_loss double precision not null,
  take_profit double precision not null,
  units integer not null,
  status text not null check (status in ('queued', 'sent', 'filled', 'rejected', 'expired')),
  reason text,
  lots double precision,
  fill_price double precision,
  created_at_ms bigint not null,
  updated_at_ms bigint not null
);
create index if not exists mt5_demo_orders_created_idx on mt5_demo_orders (created_at_ms);
