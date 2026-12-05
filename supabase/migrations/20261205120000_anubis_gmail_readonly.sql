-- ANUBIS Gmail read-only OAuth connections. Tokens are encrypted in Edge Functions and never exposed to browser roles.
create table if not exists public.gmail_connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  encrypted_refresh_token text not null,
  token_nonce text not null,
  scopes text[] not null default array['https://www.googleapis.com/auth/gmail.readonly'],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, email)
);
create table if not exists public.gmail_oauth_states (
  state_hash text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.gmail_connections enable row level security;
alter table public.gmail_oauth_states enable row level security;
revoke all on public.gmail_connections from anon, authenticated;
revoke all on public.gmail_oauth_states from anon, authenticated;
grant all on public.gmail_connections to service_role;
grant all on public.gmail_oauth_states to service_role;
create index if not exists gmail_connections_owner_idx on public.gmail_connections(owner_id);
create index if not exists gmail_oauth_states_expiry_idx on public.gmail_oauth_states(expires_at);
