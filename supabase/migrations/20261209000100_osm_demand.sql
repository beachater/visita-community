-- "I want to see inside" on OpenStreetMap cafes (2026-12-09). A cafe without a
-- 3D scan counts as not on Visita yet, so the navy-V cafes from OpenStreetMap
-- (osm_cafes) get the same button as unscanned Visita cafes, and their
-- requests join the admin demand queue.
--
-- A request keeps the cafe's OpenStreetMap ref plus a copy of its name and
-- position (the existing name/lat/lng columns), with no foreign key: a refresh
-- may drop a cafe from osm_cafes, and its requests should still count. Still
-- written only by the /api/demand Worker route (service role).

alter table public.demand_requests
  add column osm_ref text check (osm_ref ~ '^(node|way|relation|geoapify)/[A-Za-z0-9_-]+$' and char_length(osm_ref) <= 320);

alter table public.demand_requests drop constraint demand_requests_target;
alter table public.demand_requests
  add constraint demand_requests_target check (venue_id is not null or google_place_id is not null or osm_ref is not null);

-- One request per device per OpenStreetMap cafe, and the per-network daily cap.
create unique index demand_requests_osm_device_idx on public.demand_requests (osm_ref, device_id) where osm_ref is not null;
create index demand_requests_osm_ip_hash_idx on public.demand_requests (osm_ref, ip_hash, created_at) where osm_ref is not null and ip_hash is not null;

-- The queue now lists both kinds. `source` says which: 'visita' rows carry
-- venue_id and slug; 'osm' rows carry osm_ref (named from osm_cafes when the
-- cafe is still there, else from the copy kept with the request).
drop function public.admin_demand_queue();

create function public.admin_demand_queue()
returns table (
  source       text,
  venue_id     uuid,
  osm_ref      text,
  name         text,
  slug         text,
  address      text,
  is_published boolean,
  scanned      boolean,
  has_owner    boolean,
  total        bigint,
  last_7_days  bigint,
  last_30_days bigint,
  signed_in    bigint,
  first_at     timestamptz,
  last_at      timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'only admins can see the demand queue' using errcode = '42501';
  end if;

  return query
  select * from (
    select
      'visita'::text,
      v.id,
      null::text,
      v.name,
      v.slug::text,
      v.address,
      v.is_published,
      v.splat_url is not null,
      exists (select 1 from public.venue_owners o where o.venue_id = v.id and o.status = 'approved'),
      count(*),
      count(*) filter (where d.created_at >= now() - interval '7 days'),
      count(*) filter (where d.created_at >= now() - interval '30 days'),
      count(d.profile_id),
      min(d.created_at),
      max(d.created_at)
    from public.demand_requests d
    join public.venues v on v.id = d.venue_id
    group by v.id

    union all

    select
      'osm'::text,
      null::uuid,
      d.osm_ref,
      coalesce(max(c.name), max(d.name), d.osm_ref),
      null::text,
      max(c.address),
      false,
      false,
      false,
      count(*),
      count(*) filter (where d.created_at >= now() - interval '7 days'),
      count(*) filter (where d.created_at >= now() - interval '30 days'),
      count(d.profile_id),
      min(d.created_at),
      max(d.created_at)
    from public.demand_requests d
    left join public.osm_cafes c on c.osm_ref = d.osm_ref
    where d.osm_ref is not null
    group by d.osm_ref
  ) q
  order by 12 desc, 10 desc, 15 desc;
end;
$$;

revoke execute on function public.admin_demand_queue() from public, anon;
grant execute on function public.admin_demand_queue() to authenticated;
