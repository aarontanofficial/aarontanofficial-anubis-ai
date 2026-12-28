-- ANUBIS affiliate content workspace. Owner-scoped drafts; no publishing integration.
create table if not exists public.affiliate_content (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 product_title text not null check (char_length(product_title) between 1 and 240),
 product_url text not null check (char_length(product_url) <= 2048),
 affiliate_url text not null check (char_length(affiliate_url) <= 2048),
 price_text text,
 image_urls jsonb not null default '[]'::jsonb check (jsonb_typeof(image_urls) = 'array'),
 product_notes text,
 script text,
 caption text,
 status text not null default 'draft' check (status in ('draft','approved','rejected')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.affiliate_content enable row level security;
drop policy if exists "affiliate content owner access" on public.affiliate_content;
create policy "affiliate content owner access" on public.affiliate_content
 for all to authenticated using ((select auth.uid()) = owner_id)
 with check ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.affiliate_content to authenticated;
create index if not exists affiliate_content_owner_created_idx
 on public.affiliate_content(owner_id, created_at desc);
