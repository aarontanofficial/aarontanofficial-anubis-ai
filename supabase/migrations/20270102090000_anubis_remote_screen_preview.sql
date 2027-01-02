alter table public.anubis_remote_devices
  add column if not exists preview_enabled boolean not null default false,
  add column if not exists preview_frame text,
  add column if not exists preview_updated_at timestamptz;

comment on column public.anubis_remote_devices.preview_enabled is
  'Owner-controlled switch for live desktop preview capture.';
comment on column public.anubis_remote_devices.preview_frame is
  'Latest authenticated JPEG preview frame, base64 encoded; cleared when preview stops.';
comment on column public.anubis_remote_devices.preview_updated_at is
  'Timestamp of the most recently accepted preview frame.';
