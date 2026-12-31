-- Verbatim's storage in the Supabase project that also handles its sign-in.
-- Run once in the project's SQL editor, after replacing STORE_SECRET_SHA256 at the bottom with the
-- SHA-256 (hex) of the STORE_SECRET the server is given:
--   printf %s "$STORE_SECRET" | shasum -a 256
--
-- The tables are closed to every API key (row level security on, no policies). The server reaches
-- them only through verbatim(), which checks that secret first, so the app never needs the
-- project's secret key and its own secret opens nothing but these rows.

create table if not exists public.verbatim_profile (
  id int primary key check (id = 1),
  version bigint not null default 0,
  data text
);
insert into public.verbatim_profile (id) values (1) on conflict do nothing;

create table if not exists public.verbatim_sessions (
  hash text primary key,
  expires bigint not null
);

create table if not exists public.verbatim_key (
  id int primary key check (id = 1),
  hash text not null
);

alter table public.verbatim_profile enable row level security;
alter table public.verbatim_sessions enable row level security;
alter table public.verbatim_key enable row level security;
revoke all on public.verbatim_profile, public.verbatim_sessions, public.verbatim_key from anon, authenticated;

create or replace function public.verbatim(secret text, action text, args jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  changed int;
  result jsonb;
begin
  if secret is null or not exists (
    select 1 from public.verbatim_key k
    where k.hash = encode(sha256(convert_to(secret, 'UTF8')), 'hex')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if action = 'read' then
    select jsonb_build_object('version', p.version, 'data', p.data) into result
    from public.verbatim_profile p where p.id = 1;
    return result;
  elsif action = 'save' then
    -- Replaces the profile only if nobody saved since this copy was read.
    update public.verbatim_profile p
    set data = args->>'data', version = p.version + 1
    where p.id = 1 and p.version = (args->>'version')::bigint;
    get diagnostics changed = row_count;
    return to_jsonb(changed > 0);
  elsif action = 'has' then
    return to_jsonb(exists (
      select 1 from public.verbatim_sessions s where s.hash = args->>'hash' and s.expires > now_ms
    ));
  elsif action = 'add' then
    delete from public.verbatim_sessions s
    where s.expires <= now_ms
       or s.hash not in (select t.hash from public.verbatim_sessions t order by t.expires desc limit 30);
    insert into public.verbatim_sessions (hash, expires)
    values (args->>'hash', (args->>'expires')::bigint)
    on conflict (hash) do nothing;
    return to_jsonb(true);
  elsif action = 'drop' then
    delete from public.verbatim_sessions s where s.hash = args->>'hash';
    return to_jsonb(true);
  end if;
  raise exception 'unknown action' using errcode = '22023';
end
$$;

revoke all on function public.verbatim(text, text, jsonb) from public, authenticated;
grant execute on function public.verbatim(text, text, jsonb) to anon;

insert into public.verbatim_key (id, hash) values (1, 'STORE_SECRET_SHA256')
on conflict (id) do update set hash = excluded.hash;
