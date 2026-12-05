create table if not exists public.anubis_voice_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_month date not null,
  characters_used integer not null default 0 check (characters_used >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_month)
);
alter table public.anubis_voice_usage enable row level security;
drop policy if exists "Users can read own voice usage" on public.anubis_voice_usage;
create policy "Users can read own voice usage" on public.anubis_voice_usage
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.anubis_voice_usage from anon, authenticated;
grant select on public.anubis_voice_usage to authenticated;

create or replace function public.consume_anubis_voice_characters(
  p_user_id uuid, p_characters integer, p_monthly_limit integer
) returns table(allowed boolean, characters_used integer, monthly_limit integer)
language plpgsql security definer set search_path = ''
as $$
declare v_used integer;
begin
  if p_characters < 1 or p_characters > 12000 or p_monthly_limit < 1 then
    return query select false, 0, greatest(p_monthly_limit, 0); return;
  end if;
  insert into public.anubis_voice_usage(user_id, usage_month, characters_used)
  values (p_user_id, date_trunc('month', now() at time zone 'UTC')::date, p_characters)
  on conflict (user_id, usage_month) do update
    set characters_used = public.anubis_voice_usage.characters_used + excluded.characters_used,
        updated_at = now()
    where public.anubis_voice_usage.characters_used + excluded.characters_used <= p_monthly_limit
  returning public.anubis_voice_usage.characters_used into v_used;
  if v_used is not null then
    return query select true, v_used, p_monthly_limit;
  else
    select u.characters_used into v_used from public.anubis_voice_usage u
      where u.user_id = p_user_id
        and u.usage_month = date_trunc('month', now() at time zone 'UTC')::date;
    return query select false, coalesce(v_used, 0), p_monthly_limit;
  end if;
end;
$$;
revoke all on function public.consume_anubis_voice_characters(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_anubis_voice_characters(uuid, integer, integer) to service_role;
