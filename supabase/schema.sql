-- Wedding Guest Manager — database setup
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Safe to re-run: it only creates what is missing.

-- 1. Family members allowed to use the app -----------------------------
create table if not exists public.members (
  email      text primary key,
  name       text not null,
  role       text not null default 'editor' check (role in ('admin','editor')),
  created_at timestamptz not null default now()
);

-- 2. Guest groups and their subgroup lists -----------------------------
create table if not exists public.groups (
  name       text primary key,
  sort       int  not null default 100,
  active     boolean not null default true,
  subgroups  text[] not null default '{}'
);

-- 3. Guests: one row = one invitee, household or combined group ---------
create table if not exists public.guests (
  id                text primary key default ('N' || substr(md5(random()::text || clock_timestamp()::text), 1, 9)),
  name              text not null,
  group_name        text not null references public.groups(name) on update cascade,
  subgroup          text,
  status            text not null default 'Active' check (status in ('Active','To review','On hold','Removed')),
  entry_type        text not null default 'Guest' check (entry_type in ('Guest','Placeholder')),
  invited           int  check (invited  >= 0),
  expected          int  check (expected >= 0),
  rsvp              text not null default 'Not contacted' check (rsvp in ('Not contacted','Awaiting response','Likely attending','Confirmed','Not attending','Do not invite')),
  guest_type        text check (guest_type in ('Local','Hotel','Home guest','Outstation without hotel')),
  invitation_status text not null default 'Pending' check (invitation_status in ('Pending','Hand delivered','Digital sent','Couriered')),
  mobile            text,
  source_phone      text,
  city              text,
  invited_by        text,
  gift_planned      int check (gift_planned >= 0),
  gift_given        int check (gift_given   >= 0),
  ev_home           int check (ev_home      >= 0),
  ev_sangeet        int check (ev_sangeet   >= 0),
  ev_wedding        int check (ev_wedding   >= 0),
  ev_reception      int check (ev_reception >= 0),
  stay_name         text,
  check_in          date,
  check_out         date,
  rooms             int check (rooms >= 0),
  arrival           text,
  pickup            text,
  notes             text,
  checks            text[] not null default '{}',
  recommendation    text,
  sources           text[] not null default '{}',
  manav_names       text[] not null default '{}',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  updated_by        text
);
create index if not exists guests_group_idx  on public.guests (group_name);
create index if not exists guests_status_idx on public.guests (status);

-- 4. Change history: who changed what, when -----------------------------
create table if not exists public.change_log (
  id        bigserial primary key,
  at        timestamptz not null default now(),
  by_email  text,
  guest_id  text,
  action    text not null,
  changes   jsonb
);

-- 5. Helper: is the signed-in user on the members list? -----------------
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where lower(m.email) = lower(auth.jwt() ->> 'email'));
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where lower(m.email) = lower(auth.jwt() ->> 'email') and m.role = 'admin');
$$;

-- 6. Stamp who edited, and log every change -----------------------------
create or replace function public.guests_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
declare diff jsonb := '{}'::jsonb; k text;
begin
  if tg_op = 'INSERT' then
    new.updated_by := coalesce(auth.jwt() ->> 'email', 'import');
    return new;
  end if;
  new.updated_at := now();
  new.updated_by := auth.jwt() ->> 'email';
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if k not in ('updated_at','updated_by') and (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
      diff := diff || jsonb_build_object(k, jsonb_build_object('from', to_jsonb(old) -> k, 'to', to_jsonb(new) -> k));
    end if;
  end loop;
  if diff <> '{}'::jsonb then
    insert into change_log (by_email, guest_id, action, changes) values (auth.jwt() ->> 'email', new.id, 'update', diff);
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
  insert into change_log (by_email, guest_id, action, changes) values (auth.jwt() ->> 'email', old.id, 'delete', to_jsonb(old));
  return old;
end $$;

drop trigger if exists guests_audit_trg on public.guests;
drop trigger if exists guests_stamp_trg on public.guests;
drop trigger if exists guests_log_trg   on public.guests;
create trigger guests_stamp_trg before insert or update on public.guests
  for each row execute function public.guests_stamp();
create trigger guests_log_trg after insert or delete on public.guests
  for each row execute function public.guests_log();

-- 7. Row-level security: only listed family members can see or edit -----
alter table public.members    enable row level security;
alter table public.groups     enable row level security;
alter table public.guests     enable row level security;
alter table public.change_log enable row level security;

drop policy if exists members_read  on public.members;
drop policy if exists members_admin on public.members;
create policy members_read  on public.members for select to authenticated using (public.is_member());
create policy members_admin on public.members for all    to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists groups_all on public.groups;
create policy groups_all on public.groups for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists guests_all on public.guests;
create policy guests_all on public.guests for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists log_read on public.change_log;
create policy log_read on public.change_log for select to authenticated using (public.is_member());

-- 8. Groups and subgroups ------------------------------------------------
insert into public.groups (name, sort, subgroups) values
 ('Core Family',           1, '{Immediate,Extended,"Family by city",Other}'),
 ('Faiba Family',          2, '{"Faiba family",Extended,Other}'),
 ('Mama Family',           3, '{"Mama family",Extended,Other}'),
 ('Peer Families',         4, '{"Ba Peer","Kalpu Peer","Aayushi / Akshita Peer","Darshana Peer","Raksha Peer","Deepu Peer","Shobhna Peer","Sarika Peer","Rekha Peer"}'),
 ('Family Friends',        5, '{"Combined placeholders"}'),
 ('Darsh Friends',         6, '{ASIS,College,"Close friends",Other}'),
 ('Varshilbhai Friends',   7, '{School,College,"Close friends",Other}'),
 ('Birav Friends',         8, '{School,College,"Close friends",Other}'),
 ('Baijubhai Friends',     9, '{"Close friends","Family friends","Business friends",Other}'),
 ('Darshana Friends',     10, '{}'),
 ('Sarjubhai Friends',    11, '{}'),
 ('Doctors',              12, '{}'),
 ('Association Guests',   13, '{"Chamber of Commerce","Mithai-Farsan Association","Other associations",Other}'),
 ('Modh Community',       14, '{Junu,"New Karobari","GK Parekh","Mahajan no Vando","Other Modh"}'),
 ('Business Guests',      15, '{Suppliers,Customers,"Business associates","Others BSM Factory Dada","Dadaji (Manav list)",Other}'),
 ('Bhavneshbhai Contacts',16, '{}'),
 ('Khargate Contacts',    17, '{}'),
 ('Shyam Kaka Guests',    18, '{}'),
 ('Factory Staff',        19, '{"Chitra Staff","Amdavad shop",Factory}'),
 ('Other Guests',         20, '{"ASIS teachers","VIP guests",Neighbours,"Full Misc","Kundla Trustee","Das family","Das family (on hold)","Relatives (Manav list)","Manav list – others",Other}')
on conflict (name) do nothing;

-- 9. First admin — CHANGE the email and name before running -------------
-- insert into public.members (email, name, role) values ('you@example.com', 'Das', 'admin') on conflict do nothing;

-- 10. Lock down helper functions (Supabase security advisor) -------------
-- Trigger functions are never called directly; the membership checks are
-- only needed by signed-in users inside the access rules.
revoke execute on function public.guests_stamp(), public.guests_log() from public, anon, authenticated;
revoke execute on function public.is_member(), public.is_admin() from public, anon;
grant  execute on function public.is_member(), public.is_admin() to authenticated;
