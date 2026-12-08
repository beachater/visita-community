-- Other cafes on the regular map (approved 2026-12-08). With Google Maps off
-- and "Show other cafes" on, the MapLibre map shows cafes from OpenStreetMap,
-- fetched through Geoapify Places by the admin Worker ("Refresh now") and
-- stored here. The source follows the map: Google mode keeps Google's own
-- cafes (never stored), this table is only for the OpenStreetMap map.
--
-- Kept apart from venues on purpose: OpenStreetMap data stays ODbL, so it is
-- never copied into Visita's own listings. Cafes already on Visita are left out
-- when the Worker fetches (distance + name match); admins hide what's left
-- over that is wrong, closed or a duplicate. A hide survives refreshes.
--
-- Visitors read the visible rows through the consumer site's edge-cached
-- /api/other-cafes.json; nobody's browser ever calls Geoapify.

create table public.osm_cafes (
  -- 'node/123', 'way/456' or 'relation/789' from OpenStreetMap; 'geoapify/<place id>' if OSM's id is missing.
  osm_ref       text primary key check (osm_ref ~ '^(node|way|relation|geoapify)/[A-Za-z0-9_-]+$' and char_length(osm_ref) <= 320),
  name          text not null check (char_length(trim(name)) between 1 and 200),
  lat           double precision not null check (lat between -90 and 90),
  lng           double precision not null check (lng between -180 and 180),
  address       text check (char_length(address) <= 300),
  -- OpenStreetMap's opening_hours, as written there ("Mo-Sa 08:00-22:00; Su off").
  opening_hours text check (char_length(opening_hours) <= 500),
  -- Geoapify's cafe subtype: cafe, coffee, coffee_shop, tea, bubble_tea.
  kind          text check (char_length(kind) <= 40),
  hidden        boolean not null default false,
  fetched_at    timestamptz not null default now()
);

alter table public.osm_cafes enable row level security;

create policy "anyone reads other cafes that aren't hidden"
  on public.osm_cafes for select
  to anon, authenticated
  using (not hidden);

create policy "admins manage other cafes"
  on public.osm_cafes for all
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select on public.osm_cafes to anon, authenticated;
grant insert, update, delete on public.osm_cafes to authenticated;

-- One refresh in one transaction: new cafes are added, known ones updated
-- (their hidden flag untouched), and cafes no longer in the list are removed,
-- except hidden ones, so a hide still holds if the cafe comes back. Runs as
-- the caller, so RLS applies too. p_cafes is a JSON array of
-- { osm_ref, name, lat, lng, address, opening_hours, kind }.
create or replace function public.admin_refresh_osm_cafes(p_cafes jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  added integer := 0;
  updated integer := 0;
  removed integer := 0;
begin
  if not public.is_admin() then
    raise exception 'only admins can refresh other cafes' using errcode = '42501';
  end if;
  if jsonb_typeof(p_cafes) is distinct from 'array' then
    raise exception 'expected a list of cafes' using errcode = '22023';
  end if;

  with incoming as (
    select distinct on (c.osm_ref) c.*
    from jsonb_to_recordset(p_cafes) as c(osm_ref text, name text, lat double precision, lng double precision, address text, opening_hours text, kind text)
    order by c.osm_ref
  ), upserted as (
    insert into public.osm_cafes as o (osm_ref, name, lat, lng, address, opening_hours, kind, fetched_at)
    select i.osm_ref, i.name, i.lat, i.lng, i.address, i.opening_hours, i.kind, now() from incoming i
    on conflict (osm_ref) do update
      set name = excluded.name,
          lat = excluded.lat,
          lng = excluded.lng,
          address = excluded.address,
          opening_hours = excluded.opening_hours,
          kind = excluded.kind,
          fetched_at = excluded.fetched_at
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted)
  into added, updated
  from upserted;

  delete from public.osm_cafes o
  where not o.hidden
    and not exists (
      select 1 from jsonb_to_recordset(p_cafes) as c(osm_ref text) where c.osm_ref = o.osm_ref
    );
  get diagnostics removed = row_count;

  return jsonb_build_object('added', added, 'updated', updated, 'removed', removed);
end;
$$;

revoke execute on function public.admin_refresh_osm_cafes(jsonb) from public, anon;
grant execute on function public.admin_refresh_osm_cafes(jsonb) to authenticated;

comment on column public.platform_settings.other_cafes is
  'Show cafes not on Visita yet. The source follows the map: Google''s cafes on the Google map, OpenStreetMap cafes (osm_cafes) on the regular map.';
