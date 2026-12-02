-- Durable cross-device store for お知らせ / 固定仮損益 / Web Push.
-- Replaces ephemeral .data JSON that vanishes across deploys / instances.

create table if not exists server_notices (
  id text primary key,
  payload jsonb not null,
  received_at_ms bigint not null
);

create index if not exists server_notices_received_at_ms_idx
  on server_notices (received_at_ms desc);

create table if not exists fixed_pnl_snapshots (
  key text primary key,
  payload jsonb not null,
  when_ms bigint not null,
  updated_at_ms bigint not null
);

create index if not exists fixed_pnl_snapshots_when_ms_idx
  on fixed_pnl_snapshots (when_ms desc);

create table if not exists push_subscriptions (
  endpoint text primary key,
  payload jsonb not null,
  updated_at_ms bigint not null
);

create table if not exists vapid_keys (
  id integer primary key check (id = 1),
  public_key text not null,
  private_key text not null,
  subject text not null,
  updated_at_ms bigint not null
);
