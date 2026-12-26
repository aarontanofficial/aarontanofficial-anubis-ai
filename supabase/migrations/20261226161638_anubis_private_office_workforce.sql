-- ANUBIS Private AI Office: owner-scoped task and agent execution history.
create table if not exists public.office_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null check (char_length(title) between 1 and 240),
  department text not null check (department in ('administration','marketing')),
  assigned_agent text not null,
  status text not null default 'planning' check (status in ('planning','in_progress','completed','failed','cancelled')),
  request_text text not null check (char_length(request_text) between 1 and 12000),
  source_material text,
  plan jsonb not null default '[]'::jsonb,
  result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint office_tasks_id_owner_unique unique (id, owner_id)
);
create table if not exists public.office_agent_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  step_index integer not null default 0 check (step_index >= 0),
  agent_id text not null,
  agent_name text not null,
  status text not null check (status in ('completed','failed')),
  task_prompt text not null,
  result text,
  model text not null default 'openai/gpt-oss-20b',
  created_at timestamptz not null default now(),
  completed_at timestamptz not null default now(),
  constraint office_agent_runs_task_owner_fkey foreign key (task_id, owner_id) references public.office_tasks(id, owner_id) on delete cascade
);
create index if not exists office_tasks_owner_created_idx on public.office_tasks(owner_id, created_at desc);
create index if not exists office_tasks_owner_status_idx on public.office_tasks(owner_id, status);
create index if not exists office_agent_runs_task_step_idx on public.office_agent_runs(task_id, step_index);
alter table public.office_tasks enable row level security;
alter table public.office_agent_runs enable row level security;
revoke all on table public.office_tasks from anon, authenticated;
revoke all on table public.office_agent_runs from anon, authenticated;
grant select, insert, update on table public.office_tasks to authenticated;
grant select, insert on table public.office_agent_runs to authenticated;
drop policy if exists "office tasks owner read" on public.office_tasks;
create policy "office tasks owner read" on public.office_tasks for select to authenticated using ((select auth.uid()) = owner_id);
drop policy if exists "office tasks owner insert" on public.office_tasks;
create policy "office tasks owner insert" on public.office_tasks for insert to authenticated
with check ((select auth.uid()) = owner_id and (project_id is null or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))));
drop policy if exists "office tasks owner update" on public.office_tasks;
create policy "office tasks owner update" on public.office_tasks for update to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id and (project_id is null or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))));
drop policy if exists "office agent runs owner read" on public.office_agent_runs;
create policy "office agent runs owner read" on public.office_agent_runs for select to authenticated using ((select auth.uid()) = owner_id);
drop policy if exists "office agent runs owner insert" on public.office_agent_runs;
create policy "office agent runs owner insert" on public.office_agent_runs for insert to authenticated
with check ((select auth.uid()) = owner_id and exists (select 1 from public.office_tasks t where t.id = task_id and t.owner_id = (select auth.uid())));
