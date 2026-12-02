-- Update 2: per-event "invited" ticks and a managed list of hotels.
-- Safe to re-run. Run after schema.sql and passcode.sql.

alter table public.guests
  add column if not exists inv_home      boolean not null default false,
  add column if not exists inv_sangeet   boolean not null default false,
  add column if not exists inv_wedding   boolean not null default false,
  add column if not exists inv_reception boolean not null default false;

create table if not exists public.stays (
  name   text primary key,
  kind   text not null default 'Hotel' check (kind in ('Hotel','Home')),
  sort   int  not null default 100,
  active boolean not null default true
);
alter table public.stays enable row level security;
drop policy if exists stays_all on public.stays;
create policy stays_all on public.stays for all to anon, authenticated
  using (public.is_member() or public.has_passcode()) with check (public.is_member() or public.has_passcode());

insert into public.stays (name, kind, sort) values ('Sarovar', 'Hotel', 1), ('Other', 'Hotel', 2)
on conflict (name) do nothing;
