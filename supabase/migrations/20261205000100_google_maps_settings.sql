-- Google Maps behind a switch (approved 2026-12-05).
--
-- 1. Two more platform switches, both off by default, so nothing changes
--    until an admin turns them on.
--
--      google_maps   The visitor map runs on Google Maps (our pins unchanged).
--                    Off: today's map.
--      other_cafes   Grey pins for cafes on Google that aren't on Visita yet.
--                    Only shows while google_maps is on (Google's terms: Google
--                    place data may only be shown on a Google map).
--
-- 2. other_cafes: the grey pins, collected from Google's Places API by the
--    visitor site's Worker (lib/server/other-cafes.ts). Google's terms allow
--    keeping place ids indefinitely and coordinates for at most 30 days, so
--    that's all we keep: no names, ratings or photos (those are fetched live
--    when someone taps a pin). A daily job deletes coordinates older than 30
--    days; the Worker refreshes the list before that.
--
-- Nobody reads these tables directly through the API except admins (for the
-- Settings page): the Worker serves the pins with the service key.

alter table public.platform_settings
  add column google_maps boolean not null default false,
  add column other_cafes boolean not null default false;

grant update (google_maps, other_cafes) on public.platform_settings to authenticated;

create table public.other_cafes (
  place_id   text primary key check (length(place_id) between 10 and 300),
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  fetched_at timestamptz not null default now()
);

create index other_cafes_fetched_at_idx on public.other_cafes (fetched_at);

-- One row: when the list was last collected, so only one Worker collects at a time.
create table public.other_cafes_refresh (
  id          boolean primary key default true check (id),
  started_at  timestamptz,
  finished_at timestamptz,
  found       integer not null default 0,
  error       text
);

insert into public.other_cafes_refresh (id) values (true);

alter table public.other_cafes enable row level security;
alter table public.other_cafes_refresh enable row level security;

create policy "admins read other cafes" on public.other_cafes
  for select to authenticated
  using ((select public.is_admin()));

create policy "admins read other cafes refresh" on public.other_cafes_refresh
  for select to authenticated
  using ((select public.is_admin()));

revoke all on public.other_cafes, public.other_cafes_refresh from anon, authenticated;
grant select on public.other_cafes, public.other_cafes_refresh to authenticated;

-- Google's terms: coordinates may be kept for at most 30 consecutive days.
create or replace function public.purge_stale_other_cafes()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.other_cafes where fetched_at < now() - interval '30 days';
$$;

revoke execute on function public.purge_stale_other_cafes() from public, anon, authenticated;

select cron.schedule('purge-stale-other-cafes', '23 3 * * *', 'select public.purge_stale_other_cafes()');
