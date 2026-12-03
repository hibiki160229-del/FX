-- Durable virtual (paper) account — entries/closes must survive closed tabs.
-- Single shared account for this personal USD/JPY money-game app.

create table if not exists paper_account (
  id text primary key check (id = 'default'),
  payload jsonb not null,
  updated_at_ms bigint not null
);
