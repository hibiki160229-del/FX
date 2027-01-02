-- Server-side desk sessions. Only a hash of each session id is stored.
create table if not exists desk_sessions (
  id_hash text primary key,
  password_tag text not null,
  expires_at_ms bigint not null
);

-- Shared counters for password attempts and data provider credits.
create table if not exists rate_counters (
  key text primary key,
  window_start_ms bigint not null,
  count integer not null
);

-- One row: lease and progress of the external cron tick.
create table if not exists cron_tick_state (
  id text primary key,
  lease_owner text,
  lease_until_ms bigint not null default 0,
  last_ok_ms bigint not null default 0,
  last_full_ms bigint not null default 0,
  last_analysis_ms bigint not null default 0,
  last_source text,
  last_error text,
  last_error_ms bigint not null default 0
);
insert into cron_tick_state (id) values ('default') on conflict (id) do nothing;
