-- Family passcode access (no email sign-in).
-- The passcode lives only in the database, never in this repository.
-- Change it with:  update public.app_settings set family_passcode = 'new-code' where id = 1;

create table if not exists public.app_settings (
  id              int primary key default 1 check (id = 1),
  family_passcode text not null
);
alter table public.app_settings enable row level security;   -- no policies: unreadable through the API

create or replace function public.has_passcode() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.app_settings s
    where length(s.family_passcode) >= 8
      and s.family_passcode = coalesce(current_setting('request.headers', true)::json ->> 'x-family-key', '')
  );
$$;
revoke execute on function public.has_passcode() from public;
grant  execute on function public.has_passcode() to anon, authenticated;

-- Who made a change: signed-in email, or the name typed on the passcode screen.
create or replace function public.editor_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'email',
                  nullif(left(current_setting('request.headers', true)::json ->> 'x-editor-name', 60), ''));
$$;
revoke execute on function public.editor_name() from public, anon, authenticated;

create or replace function public.guests_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare diff jsonb := '{}'::jsonb; k text;
begin
  if tg_op = 'INSERT' then
    new.updated_by := coalesce(public.editor_name(), 'import');
    return new;
  end if;
  new.updated_at := now();
  new.updated_by := public.editor_name();
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k not in ('updated_at','updated_by') and (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
      diff := diff || jsonb_build_object(k, jsonb_build_object('from', to_jsonb(old) -> k, 'to', to_jsonb(new) -> k));
    end if;
  end loop;
  if diff <> '{}'::jsonb then
    insert into change_log (by_email, guest_id, action, changes) values (public.editor_name(), new.id, 'update', diff);
  end if;
  return new;
end $$;

create or replace function public.guests_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into change_log (by_email, guest_id, action, changes) values (new.updated_by, new.id, 'insert', jsonb_build_object('name', new.name));
    return new;
  end if;
  insert into change_log (by_email, guest_id, action, changes) values (public.editor_name(), old.id, 'delete', to_jsonb(old));
  return old;
end $$;
revoke execute on function public.guests_stamp(), public.guests_log() from public, anon, authenticated;

drop policy if exists groups_all on public.groups;
create policy groups_all on public.groups for all to anon, authenticated
  using (public.is_member() or public.has_passcode()) with check (public.is_member() or public.has_passcode());

drop policy if exists guests_all on public.guests;
create policy guests_all on public.guests for all to anon, authenticated
  using (public.is_member() or public.has_passcode()) with check (public.is_member() or public.has_passcode());

drop policy if exists log_read on public.change_log;
create policy log_read on public.change_log for select to anon, authenticated
  using (public.is_member() or public.has_passcode());

grant execute on function public.is_member(), public.is_admin() to anon;
