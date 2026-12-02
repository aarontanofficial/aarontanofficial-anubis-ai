-- ANUBIS phases 2–6: persistent conversation history and reminder records
create table if not exists public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  created_at timestamptz not null default now()
);
alter table public.conversation_messages enable row level security;
drop policy if exists "conversation owner read" on public.conversation_messages;
create policy "conversation owner read" on public.conversation_messages for select to authenticated using ((select auth.uid()) = owner_id);
drop policy if exists "conversation owner insert" on public.conversation_messages;
create policy "conversation owner insert" on public.conversation_messages for insert to authenticated with check ((select auth.uid()) = owner_id);
drop policy if exists "conversation owner delete" on public.conversation_messages;
create policy "conversation owner delete" on public.conversation_messages for delete to authenticated using ((select auth.uid()) = owner_id);
grant select, insert, delete on public.conversation_messages to authenticated;

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 240),
  details text,
  due_at timestamptz,
  timezone text not null default 'Asia/Manila',
  recurrence text not null default 'none' check (recurrence in ('none','daily','weekly','monthly')),
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reminders enable row level security;
drop policy if exists "reminder owner access" on public.reminders;
create policy "reminder owner access" on public.reminders for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

drop policy if exists "audit owner insert" on public.audit_events;
create policy "audit owner insert" on public.audit_events for insert to authenticated with check ((select auth.uid()) = owner_id);
grant insert on public.audit_events to authenticated;
grant select, insert, update, delete on public.reminders to authenticated;

create unique index if not exists projects_owner_external_id_uidx
on public.projects(owner_id, external_id);
