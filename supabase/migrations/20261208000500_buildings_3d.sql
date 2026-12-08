-- 3D buildings (approved 2026-12-08): on the standard (OpenStreetMap) map,
-- buildings rise in 3D when visitors zoom in close. Off by default, so nothing
-- changes until an admin turns it on in Admin > Settings > Map.

alter table public.platform_settings
  add column buildings_3d boolean not null default false;

grant update (buildings_3d) on public.platform_settings to authenticated;
