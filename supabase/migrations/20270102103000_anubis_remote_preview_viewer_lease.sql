alter table public.anubis_remote_devices
  add column if not exists preview_viewer_seen_at timestamptz;
comment on column public.anubis_remote_devices.preview_viewer_seen_at is
  'Short viewer lease; desktop capture automatically stops when the PWA stops checking in.';