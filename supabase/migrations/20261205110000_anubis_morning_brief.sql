-- ANUBIS Morning Brief: 07:00 Asia/Manila queue and owner-scoped storage.
create extension if not exists pg_cron with schema pg_catalog;

create table if not exists public.morning_briefs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  briefing_date date not null,
  city text not null default 'Quezon City',
  brief text,
  briefing_data jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','ready','failed')),
  generated_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, briefing_date)
);

alter table public.morning_briefs enable row level security;
drop policy if exists "morning brief owner access" on public.morning_briefs;
create policy "morning brief owner access" on public.morning_briefs
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create index if not exists morning_briefs_owner_date_idx
  on public.morning_briefs(owner_id, briefing_date desc);

create or replace function public.queue_anubis_morning_briefs()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_owner uuid;
begin
  for v_owner in
    select id from public.user_profiles
    union select owner_id from public.projects
    union select owner_id from public.reminders
    union select owner_id from public.action_requests
  loop
    insert into public.morning_briefs(owner_id, briefing_date, city, briefing_data, status)
    values (
      v_owner, v_today, 'Quezon City',
      jsonb_build_object(
        'scheduled', true, 'timezone', 'Asia/Manila', 'scheduled_time', '07:00',
        'tasks', coalesce((select jsonb_agg(jsonb_build_object('title',r.title,'details',r.details,'due_at',r.due_at,'status',r.status)) from public.reminders r where r.owner_id=v_owner and r.status='active' and (r.due_at is null or r.due_at < now()+interval '8 days')), '[]'::jsonb),
        'projects', coalesce((select jsonb_agg(jsonb_build_object('name',p.name,'description',p.description,'repository_url',p.repository_url,'updated_at',p.updated_at,'status',p.status)) from public.projects p where p.owner_id=v_owner and p.status='active'), '[]'::jsonb),
        'pending_actions', coalesce((select jsonb_agg(jsonb_build_object('summary',a.summary,'risk_level',a.risk_level,'created_at',a.created_at)) from public.action_requests a where a.owner_id=v_owner and a.status='pending'), '[]'::jsonb)
      ), 'queued'
    ) on conflict (owner_id,briefing_date) do nothing;
  end loop;
end;
$$;

revoke all on function public.queue_anubis_morning_briefs() from public, anon, authenticated;
grant execute on function public.queue_anubis_morning_briefs() to postgres, service_role;

select cron.schedule('anubis-morning-brief-0700-manila','0 23 * * *','select public.queue_anubis_morning_briefs()');
