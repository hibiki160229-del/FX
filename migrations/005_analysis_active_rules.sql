-- Durable always-on / user-adopted signal rule set.
-- Survives process restart so closed-app entry fire + desk reload keep stickies.

create table if not exists analysis_active_rules (
  id text primary key check (id = 'default'),
  payload jsonb not null,
  updated_at_ms bigint not null
);
