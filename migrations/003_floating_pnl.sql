-- Always-on floating / open mark-to-market (シグナル仮損益 + 建玉含み損益).
-- Refreshed by the server watcher while no browser tab is open.

create table if not exists floating_pnl_state (
  id text primary key check (id = 'default'),
  payload jsonb not null,
  mark double precision not null,
  updated_at_ms bigint not null
);
