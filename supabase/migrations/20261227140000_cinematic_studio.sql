-- ANUBIS Cinematic Studio: private projects, resumable jobs, assets and append-only events.
-- Apply to the dedicated ANUBIS Supabase project after reviewing the migration.
create extension if not exists pgcrypto;

create table if not exists public.cinematic_projects (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 title text not null check (char_length(title) between 1 and 100),
 description text,
 mode text not null default 'hybrid' check (mode in ('hybrid','code_first','open_weight')),
 aspect_ratio text not null default '9:16' check (aspect_ratio in ('9:16','16:9','1:1','4:5')),
 target_duration_seconds integer not null default 30 check (target_duration_seconds between 5 and 600),
 status text not null default 'active' check (status in ('active','paused','archived')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cinematic_jobs (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid not null references public.cinematic_projects(id) on delete cascade,
 title text not null,
 brief text not null check (char_length(brief) between 1 and 5000),
 mode text not null check (mode in ('hybrid','code_first','open_weight')),
 status text not null default 'awaiting_brief_approval' check (status in ('draft','awaiting_brief_approval','planning','awaiting_shot_approval','preflight','queued','running','quality_check','awaiting_final_review','completed','cancelled','blocked_missing_route','blocked_license','blocked_budget','failed')),
 stage text not null default 'Brief review',
 progress integer not null default 0 check (progress between 0 and 100),
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.cinematic_assets (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid not null references public.cinematic_projects(id) on delete cascade,
 job_id uuid references public.cinematic_jobs(id) on delete set null,
 name text not null,
 asset_type text not null check (asset_type in ('reference','keyframe','video','audio','subtitle','thumbnail','export','other')),
 storage_path text,
 mime_type text,
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create table if not exists public.cinematic_job_events (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 project_id uuid not null references public.cinematic_projects(id) on delete cascade,
 job_id uuid not null references public.cinematic_jobs(id) on delete cascade,
 event_type text not null,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);

create index if not exists cinematic_projects_owner_updated_idx on public.cinematic_projects(owner_id,updated_at desc);
create index if not exists cinematic_jobs_owner_created_idx on public.cinematic_jobs(owner_id,created_at desc);
create index if not exists cinematic_jobs_project_idx on public.cinematic_jobs(project_id,created_at desc);
create index if not exists cinematic_assets_project_idx on public.cinematic_assets(project_id,created_at desc);
create index if not exists cinematic_events_job_idx on public.cinematic_job_events(job_id,created_at desc);

alter table public.cinematic_projects enable row level security;
alter table public.cinematic_jobs enable row level security;
alter table public.cinematic_assets enable row level security;
alter table public.cinematic_job_events enable row level security;

drop policy if exists "cinematic projects owner access" on public.cinematic_projects;
create policy "cinematic projects owner access" on public.cinematic_projects for all to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
drop policy if exists "cinematic jobs owner access" on public.cinematic_jobs;
create policy "cinematic jobs owner access" on public.cinematic_jobs for all to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
drop policy if exists "cinematic assets owner access" on public.cinematic_assets;
create policy "cinematic assets owner access" on public.cinematic_assets for all to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
drop policy if exists "cinematic events owner read" on public.cinematic_job_events;
create policy "cinematic events owner read" on public.cinematic_job_events for select to authenticated using ((select auth.uid())=owner_id);
drop policy if exists "cinematic events owner insert" on public.cinematic_job_events;
create policy "cinematic events owner insert" on public.cinematic_job_events for insert to authenticated with check ((select auth.uid())=owner_id);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('cinematic-assets','cinematic-assets',false,524288000,array['image/png','image/jpeg','image/webp','video/mp4','video/webm','audio/mpeg','audio/wav','audio/mp4','text/vtt','text/plain'])
on conflict (id) do nothing;

drop policy if exists "cinematic storage owner read" on storage.objects;
create policy "cinematic storage owner read" on storage.objects for select to authenticated using (bucket_id='cinematic-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "cinematic storage owner insert" on storage.objects;
create policy "cinematic storage owner insert" on storage.objects for insert to authenticated with check (bucket_id='cinematic-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "cinematic storage owner update" on storage.objects;
create policy "cinematic storage owner update" on storage.objects for update to authenticated using (bucket_id='cinematic-assets' and (storage.foldername(name))[1]=(select auth.uid())::text) with check (bucket_id='cinematic-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "cinematic storage owner delete" on storage.objects;
create policy "cinematic storage owner delete" on storage.objects for delete to authenticated using (bucket_id='cinematic-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
