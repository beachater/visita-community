-- Google Maps behind a switch (approved 2026-12-05). Two more platform
-- switches, both off by default, so nothing changes until an admin turns them on.
--
--   google_maps   The visitor map runs on Google Maps (our pins unchanged).
--                 Off: today's map.
--   other_cafes   Tapping Google's icon for a cafe that isn't on Visita opens
--                 a Visita card with its details from Google. Only works while
--                 google_maps is on (Google's terms: Google place data may only
--                 be shown on a Google map). Nothing from Google is stored.

alter table public.platform_settings
  add column google_maps boolean not null default false,
  add column other_cafes boolean not null default false;

grant update (google_maps, other_cafes) on public.platform_settings to authenticated;
