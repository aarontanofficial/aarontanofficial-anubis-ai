-- ANUBIS AI Relay inbox. Applied to the existing ANUBIS Supabase project.
-- Writes are restricted to the service role Edge Function; signed-in app users may read only.
create table if not exists public.anubis_relay_inbox (
  message_id text primary key,
  schema_version text not null default '1.0' check (schema_version = '1.0'),
  sender text not null check (sender = 'company_chatgpt'),
  recipient text not null check (recipient = 'personal_anubis'),
  message_type text not null check (message_type in ('campaign_brief','campaign_update','acknowledgement','question','approval_request','status_report','system_notice','test')),
  subject text not null check (char_length(subject) between 1 and 180),
  body text not null check (char_length(body) between 1 and 12000),
  campaign_id text,
  in_reply_to text,
  supersedes text,
  attachments jsonb not null default '[]'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  original_status text not null check (original_status in ('submitted','acknowledged','processing','completed','needs_clarification','rejected')),
  message_created_at timestamptz not null,
  source_repository text not null check (source_repository = 'aarontanofficial/anubis-ai-relay'),
  source_commit_sha text not null,
  source_path text not null,
  source_url text not null,
  raw_message jsonb not null,
  processing_status text not null default 'queued' check (processing_status in ('queued','processing','processed','failed','ignored')),
  processing_note text,
  acknowledgement jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists anubis_relay_inbox_queue_idx on public.anubis_relay_inbox (processing_status, received_at desc);
create index if not exists anubis_relay_inbox_campaign_idx on public.anubis_relay_inbox (campaign_id) where campaign_id is not null;
alter table public.anubis_relay_inbox enable row level security;
revoke all on table public.anubis_relay_inbox from anon, authenticated;
grant select on table public.anubis_relay_inbox to authenticated;
drop policy if exists "Authenticated users can read ANUBIS relay inbox" on public.anubis_relay_inbox;
create policy "Authenticated users can read ANUBIS relay inbox" on public.anubis_relay_inbox for select to authenticated using (true);
