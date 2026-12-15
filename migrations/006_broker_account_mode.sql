-- Durable demo|live account mode for future trading credential selection.
-- Default is demo; auto-trade remains hard-off until a later explicit enable.

create table if not exists broker_account_mode (
  id text primary key check (id = 'default'),
  mode text not null check (mode in ('demo', 'live')),
  updated_at_ms bigint not null
);
