-- Last successful always-on signal/MTM tick (keepalive / watcher).
-- Lets the desk show that closed-PC updates are actually running.

create table if not exists watch_status (
  id integer primary key check (id = 1),
  last_tick_at_ms bigint not null,
  payload jsonb not null default '{}'::jsonb
);
