-- Colour groups for "Good to know" (approved 2026-12-01). Each amenity
-- belongs to one group, shown as a colour on the visitor site:
--   work    blue    (Wi-Fi, outlets, time limit)
--   comfort teal    (tables, seats, climate, restroom...)
--   paying  violet  (payment, minimum spend, parking)
-- Admins set it per amenity in the amenity catalog.

alter table public.amenity_definitions
  add column category text not null default 'comfort'
    check (category in ('work', 'comfort', 'paying'));

comment on column public.amenity_definitions.category is
  'Colour group on the visitor site: work, comfort or paying.';

update public.amenity_definitions set category = 'work'
  where key in ('wifi', 'power_outlets', 'time_limit');
update public.amenity_definitions set category = 'paying'
  where key in ('payment_methods', 'min_spend', 'parking');
