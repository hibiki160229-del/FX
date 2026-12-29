-- Desk password session HMAC key. Generated at runtime; never a user secret.
create table if not exists desk_auth_kv (
  key text primary key,
  value text not null
);
