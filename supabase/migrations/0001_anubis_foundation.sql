-- ANUBIS foundation schema. Apply only to the dedicated ANUBIS Supabase project.
create extension if not exists pgcrypto;
create table if not exists public.user_profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text,
 created_at timestamptz not null default now()
);
create table if not exists public.projects (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 name text not null,
 description text,
 source_type text not null default 'manual' check (source_type in ('manual','github','supabase','local')),
 external_id text,
 repository_url text,
 status text not null default 'active' check (status in ('active','paused','archived')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(owner_id,source_type,external_id)
);
create table if not exists public.project_memories (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid references public.projects(id) on delete cascade,
 memory_type text not null default 'note',
 content text not null,
 source_ref text,
 created_at timestamptz not null default now()
);
create table if not exists public.action_requests (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid references public.projects(id) on delete set null,
 action_type text not null,
 target text,
 summary text not null,
 payload jsonb not null default '{}'::jsonb,
 risk_level text not null check (risk_level in ('routine','sensitive','high_impact')),
 status text not null default 'pending' check (status in ('pending','approved','rejected','executing','completed','failed','cancelled')),
 approved_at timestamptz,
 executed_at timestamptz,
 result jsonb,
 created_at timestamptz not null default now()
);
create table if not exists public.audit_events (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 action_request_id uuid references public.action_requests(id) on delete set null,
 event_type text not null,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
alter table public.user_profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_memories enable row level security;
alter table public.action_requests enable row level security;
alter table public.audit_events enable row level security;
create policy "profile owner access" on public.user_profiles for all to authenticated using (id=auth.uid()) with check (id=auth.uid());
create policy "project owner access" on public.projects for all to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
create policy "memory owner access" on public.project_memories for all to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
create policy "action owner read" on public.action_requests for select to authenticated using (owner_id=auth.uid());
create policy "action owner create" on public.action_requests for insert to authenticated with check (owner_id=auth.uid());
create policy "audit owner read" on public.audit_events for select to authenticated using (owner_id=auth.uid());
-- Action approval/execution state changes are server-owned; no client UPDATE policy is granted.
