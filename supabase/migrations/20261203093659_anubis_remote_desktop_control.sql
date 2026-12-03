-- ANUBIS secure remote Windows desktop command relay.
create table if not exists public.anubis_remote_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null default 'Windows PC',
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create table if not exists public.anubis_remote_pairing_codes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create table if not exists public.anubis_remote_commands (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.anubis_remote_devices(id) on delete cascade,
  command jsonb not null,
  status text not null default 'pending' check (status in ('pending','running','completed','failed','cancelled')),
  result jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create index if not exists anubis_remote_devices_owner_idx on public.anubis_remote_devices(owner_id, created_at desc);
create index if not exists anubis_remote_pairing_owner_idx on public.anubis_remote_pairing_codes(owner_id, created_at desc);
create index if not exists anubis_remote_commands_device_status_idx on public.anubis_remote_commands(device_id, status, created_at);
create index if not exists anubis_remote_commands_owner_created_idx on public.anubis_remote_commands(owner_id, created_at desc);
alter table public.anubis_remote_devices enable row level security;
alter table public.anubis_remote_pairing_codes enable row level security;
alter table public.anubis_remote_commands enable row level security;
revoke all on public.anubis_remote_devices from anon, authenticated, public;
revoke all on public.anubis_remote_pairing_codes from anon, authenticated, public;
revoke all on public.anubis_remote_commands from anon, authenticated, public;
grant all on public.anubis_remote_devices to service_role;
grant all on public.anubis_remote_pairing_codes to service_role;
grant all on public.anubis_remote_commands to service_role;
