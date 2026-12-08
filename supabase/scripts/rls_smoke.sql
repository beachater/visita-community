-- RLS smoke test. Runs everything in one transaction and rolls back.
-- Usage: pnpm db:test:rls  (requires `pnpm db:start`)
\set ON_ERROR_STOP 1
begin;

-- Fixtures (rolled back at the end).
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'a@test', '{"full_name":"Alice"}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'b@test', '{"name":"Bob"}',        'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'c@test', '{}',                    'authenticated', 'authenticated');
insert into public.user_roles values ('33333333-3333-3333-3333-333333333333', 'admin');
insert into public.venues (id, slug, name, is_published) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'pub-cafe', 'Pub', true),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'draft-cafe', 'Draft', false),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'owned-cafe', 'Owned', true);
insert into public.badges (id, name, category) values ('test_badge', 'Test', 'test');

create function pg_temp.expect_error(stmt text, label text) returns void
language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL (no error): %', label;
exception
  when others then
    if sqlerrm like 'FAIL (no error)%' then raise; end if;
    raise notice 'PASS %  [%]', label, sqlerrm;
end $$;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated;

create function pg_temp.pass(label text) returns void language plpgsql as $$
begin raise notice 'PASS %', label; end $$;
grant execute on function pg_temp.pass(text) to anon, authenticated;

do $$ begin
  assert (select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111') = 'Alice';
  assert (select display_name from public.profiles where id = '22222222-2222-2222-2222-222222222222') = 'Bob';
end $$;
select pg_temp.pass('profile trigger creates profiles from Google metadata');

-- ---------- anon ----------
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin assert (select count(*) from public.venues where slug in ('pub-cafe', 'draft-cafe')) = 1, 'anon sees drafts'; end $$;
select pg_temp.pass('anon sees only published venues');
do $$ begin assert (select count(*) from public.check_ins) = 0; assert (select count(*) from public.referrals) = 0; end $$;
select pg_temp.expect_error($q$insert into public.venues (slug, name) values ('x', 'x')$q$, 'anon cannot insert venues');
select pg_temp.expect_error($q$insert into public.reviews (venue_id, rating) values ('aaaaaaaa-0000-0000-0000-000000000001', 5)$q$, 'anon cannot write reviews');

-- ---------- Alice ----------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin assert (select count(*) from public.venues where slug in ('pub-cafe', 'draft-cafe')) = 1, 'user sees drafts'; end $$;
select pg_temp.pass('user sees only published venues');
do $$ begin assert not public.is_admin(); end $$;
select pg_temp.pass('is_admin() false for regular user');

select pg_temp.expect_error($q$insert into public.reviews (id, venue_id, rating) values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 4)$q$, 'user cannot choose review id');
insert into public.reviews (venue_id, rating, body)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 4, 'Quiet, good outlets');
-- Pin a known id for the rest of the script (as postgres).
reset role;
update public.reviews set id = 'bbbbbbbb-0000-0000-0000-000000000001';
set local role authenticated;
do $$ begin assert (select author_id from public.reviews where id = 'bbbbbbbb-0000-0000-0000-000000000001') = '11111111-1111-1111-1111-111111111111'; end $$;
select pg_temp.pass('user can review a published venue; author_id defaults to auth.uid()');

select pg_temp.expect_error($q$insert into public.reviews (venue_id, rating) values ('aaaaaaaa-0000-0000-0000-000000000002', 5)$q$, 'user cannot review an unpublished venue');
select pg_temp.expect_error($q$insert into public.reviews (venue_id, rating) values ('aaaaaaaa-0000-0000-0000-000000000001', 3)$q$, 'second review on same venue rejected');
select pg_temp.expect_error($q$insert into public.reviews (venue_id, author_id, rating) values ('aaaaaaaa-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 1)$q$, 'user cannot review as someone else');
select pg_temp.expect_error($q$update public.reviews set status = 'hidden' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$q$, 'author cannot change review status');
select pg_temp.expect_error($q$update public.reviews set author_id = '22222222-2222-2222-2222-222222222222' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$q$, 'author cannot reassign review');
update public.reviews set rating = 5 where id = 'bbbbbbbb-0000-0000-0000-000000000001';
do $$ begin assert (select rating from public.reviews where id = 'bbbbbbbb-0000-0000-0000-000000000001') = 5; end $$;
select pg_temp.pass('author can edit own rating');

select pg_temp.expect_error($q$insert into public.point_events (user_id, amount, reason) values ('11111111-1111-1111-1111-111111111111', 1000, 'review')$q$, 'user cannot mint points');
select pg_temp.expect_error($q$insert into public.user_roles values ('11111111-1111-1111-1111-111111111111', 'admin')$q$, 'user cannot grant self admin');
select pg_temp.expect_error($q$insert into public.user_badges (user_id, badge_id) values ('11111111-1111-1111-1111-111111111111', 'x')$q$, 'user cannot award self badges');
select pg_temp.expect_error($q$insert into public.check_ins (user_id, venue_id) values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001')$q$, 'user cannot write check-ins');
select pg_temp.expect_error($q$insert into public.referrals (referrer_id, referred_id) values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111')$q$, 'user cannot write referrals');

update public.profiles set display_name = 'Mallory' where id = '22222222-2222-2222-2222-222222222222';
do $$ begin assert (select display_name from public.profiles where id = '22222222-2222-2222-2222-222222222222') = 'Bob', 'profile hijack'; end $$;
select pg_temp.pass('user cannot edit another profile (0 rows updated)');
update public.profiles set display_name = 'Alice P.' where id = '11111111-1111-1111-1111-111111111111';
do $$ begin assert (select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111') = 'Alice P.'; end $$;
select pg_temp.pass('user can edit own profile');
insert into public.saved_venues (venue_id) values ('aaaaaaaa-0000-0000-0000-000000000001');
do $$ begin assert (select profile_id from public.saved_venues limit 1) = '11111111-1111-1111-1111-111111111111'; end $$;
select pg_temp.pass('visitor saves a cafe; profile_id defaults to them');
select pg_temp.expect_error($q$insert into public.saved_venues (profile_id, venue_id) values ('22222222-2222-2222-2222-222222222222', 'aaaaaaaa-0000-0000-0000-000000000001')$q$, 'visitor cannot save for someone else');
select pg_temp.expect_error($q$insert into public.saved_venues (venue_id) values ('aaaaaaaa-0000-0000-0000-000000000001')$q$, 'saving twice is refused');

-- ---------- service role (Workers) ----------
reset role;
set local role service_role;
insert into public.point_events (user_id, amount, reason, source_id) values
  ('11111111-1111-1111-1111-111111111111', 10, 'review', 'bbbbbbbb-0000-0000-0000-000000000001'),
  ('22222222-2222-2222-2222-222222222222', 50, 'admin_adjustment', null);
select pg_temp.expect_error($q$insert into public.point_events (user_id, amount, reason, source_id) values ('11111111-1111-1111-1111-111111111111', 10, 'review', 'bbbbbbbb-0000-0000-0000-000000000001')$q$, 'duplicate award for same source rejected (idempotency)');
select pg_temp.expect_error($q$insert into public.review_awards (review_id, giver_id, points) values ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 5)$q$, 'self-award rejected');
insert into public.review_awards (review_id, giver_id, points) values ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 5);
select pg_temp.expect_error($q$insert into public.referrals (referrer_id, referred_id) values ('11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111')$q$, 'self-referral rejected');
select pg_temp.expect_error($q$update public.venues set scanned_at = now() where slug = 'pub-cafe'$q$, 'scan date without a scan rejected');
select pg_temp.expect_error($q$update public.venues set splat_preview_url = 'splats/x/v1-preview.sog' where slug = 'pub-cafe'$q$, 'preview without a full scan rejected');
select pg_temp.expect_error($q$update public.venues set amenities = '{"jacuzzi": {"value": true}}' where slug = 'pub-cafe'$q$, 'undefined amenity key rejected');
select pg_temp.expect_error($q$update public.venues set amenities = '{"power_outlets": {"value": "lots"}}' where slug = 'pub-cafe'$q$, 'amenity value of wrong type rejected');
select pg_temp.expect_error($q$update public.venues set amenities = '{"wifi": {}}' where slug = 'pub-cafe'$q$, 'empty amenity entry rejected');
update public.venues set amenities = '{"wifi": {"label": "100 Mbps", "value": true}, "power_outlets": {"label": "7 inside, 2 outside", "value": 9}, "payment_methods": {"value": ["Cash", "GCash"]}}' where slug = 'pub-cafe';
select pg_temp.pass('valid amenities accepted');
select pg_temp.expect_error($q$update public.venues set hours = '{"mon": ["8am", "5pm"]}' where slug = 'pub-cafe'$q$, 'malformed hours rejected');
update public.venues set hours = '{"mon": ["18:00", "02:00"], "sun": null}' where slug = 'pub-cafe';
select pg_temp.pass('overnight and closed hours accepted');
select pg_temp.expect_error($q$update public.venues set menu = '[{"name": "Latte", "price_php": "120"}]' where slug = 'pub-cafe'$q$, 'menu price as text rejected');
update public.venues set menu = '[{"name": "Latte", "price_php": 120}, {"name": "Turon"}]' where slug = 'pub-cafe';
select pg_temp.pass('valid menu accepted');

-- ---------- demand requests ("I want to see inside") ----------
insert into public.demand_requests (venue_id, device_id)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'device-aaaaaaaaaaaaaaaa');
select pg_temp.pass('service role records a demand request');
select pg_temp.expect_error($q$insert into public.demand_requests (venue_id, device_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'device-aaaaaaaaaaaaaaaa')$q$, 'one request per device per venue');
select pg_temp.expect_error($q$insert into public.demand_requests (device_id) values ('device-bbbbbbbbbbbbbbbb')$q$, 'a request needs a venue or place');
select pg_temp.expect_error($q$insert into public.demand_requests (venue_id, device_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x')$q$, 'device id must look like one');

-- ---------- Alice again: ledger visibility ----------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  assert (select count(*) from public.point_events) = 1, 'user sees others points';
  assert (select balance from public.point_balances) = 10;
  assert (select count(*) from public.point_balances) = 1;
end $$;
select pg_temp.pass('user sees only own points and balance');
do $$ begin assert (select count(*) from public.demand_requests) = 0, 'user reads demand queue'; end $$;
select pg_temp.pass('visitors cannot read the demand queue');
select pg_temp.expect_error($q$insert into public.demand_requests (venue_id, device_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'device-cccccccccccccccc')$q$, 'visitors cannot write demand directly');

-- ---------- Bob: saved cafes are private ----------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$ begin assert (select count(*) from public.saved_venues) = 0, 'bob sees alice saves'; end $$;
select pg_temp.pass('visitors cannot see other people''s saved cafes');
delete from public.saved_venues;
reset role;
do $$ begin assert (select count(*) from public.saved_venues) = 1, 'bob deleted alice saves'; end $$;
select pg_temp.pass('visitors cannot remove other people''s saved cafes');
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$insert into public.saved_venues (profile_id, venue_id) values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001')$q$, 'signed-out visitors cannot save to an account');

-- ---------- admin ----------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin assert public.is_admin(); assert (select count(*) from public.venues where slug in ('pub-cafe', 'draft-cafe')) = 2; end $$;
select pg_temp.pass('admin sees drafts');
update public.reviews set status = 'hidden' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
do $$ begin assert (select status from public.reviews where id = 'bbbbbbbb-0000-0000-0000-000000000001') = 'hidden'; end $$;
select pg_temp.pass('admin can hide a review');
do $$ begin assert (select count(*) from public.point_balances) = 2; end $$;
select pg_temp.pass('admin sees all balances');
do $$ begin assert (select count(*) from public.demand_requests) = 1; end $$;
select pg_temp.pass('admin reads the demand queue');

-- Scan draft stays off the listing until one atomic publish.
insert into public.venue_scans (id, venue_id, version, splat_key, experience) values (
  'dddddddd-0000-4000-8000-000000000001',
  'aaaaaaaa-0000-0000-0000-000000000001', 1, 'splats/pub-cafe/v1.sog',
  '{"rotation":[180,0,0],"start":{"position":[1,1.6,1],"rotation":[0,0,0]},"walkable":[[0,0],[2,0],[2,2],[0,2]],"stops":[]}'
);
do $$ begin assert (select splat_url from public.venues where slug = 'pub-cafe') is null; end $$;
select pg_temp.pass('uploading a scan draft leaves the live venue unchanged');
select public.publish_venue_scan('dddddddd-0000-4000-8000-000000000001');
do $$ begin
  assert (select splat_url from public.venues where slug = 'pub-cafe') = 'splats/pub-cafe/v1.sog';
  assert (select scan_experience->'start' is not null from public.venues where slug = 'pub-cafe');
  assert (select status from public.venue_scans where id = 'dddddddd-0000-4000-8000-000000000001') = 'published';
end $$;
select pg_temp.pass('publishing switches the scan and its experience together');

insert into public.venue_scans (id, venue_id, version, splat_key, experience) values (
  'dddddddd-0000-4000-8000-000000000002',
  'aaaaaaaa-0000-0000-0000-000000000001', 2, 'splats/pub-cafe/v2.sog',
  '{"rotation":[180,0,0],"start":{"position":[1,1.6,1],"rotation":[0,0,0]},"walkable":[[0,0],[2,0],[2,2],[0,2]],"stops":[]}'
);
select public.publish_venue_scan('dddddddd-0000-4000-8000-000000000002');
do $$ begin
  assert (select splat_url from public.venues where slug = 'pub-cafe') = 'splats/pub-cafe/v2.sog';
  assert (select status from public.venue_scans where id = 'dddddddd-0000-4000-8000-000000000001') = 'archived';
end $$;
select pg_temp.pass('replacement scan archives the prior published version');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin assert (select count(*) from public.venue_scans) = 0; end $$;
select pg_temp.pass('regular visitors cannot read scan drafts');
select pg_temp.expect_error($q$select public.publish_venue_scan('dddddddd-0000-4000-8000-000000000001')$q$, 'regular visitors cannot publish scans');
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin assert (select count(*) from public.reviews) = 0; end $$;
select pg_temp.pass('hidden review invisible to public');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin assert (select count(*) from public.reviews) = 1; end $$;
select pg_temp.pass('author still sees own hidden review');

-- ---------- venue owners: claims and approvals (PRD 4.4, 4.5) ----------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
insert into public.venue_owners (venue_id, role_title, contact_phone)
  values ('aaaaaaaa-0000-0000-0000-000000000003', 'Owner', '+63 917 123 4567');
do $$ begin
  assert (select status from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'pending';
  assert (select profile_id from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = '22222222-2222-2222-2222-222222222222';
end $$;
select pg_temp.pass('a claim starts pending and belongs to the claimant');
select pg_temp.expect_error($q$insert into public.venue_owners (venue_id, role_title, contact_phone, status) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Owner', '+63 917 123 4567', 'approved')$q$, 'claimant cannot file an approved claim');
select pg_temp.expect_error($q$update public.venue_owners set status = 'approved'$q$, 'claimant cannot approve their own claim');
select pg_temp.expect_error($q$insert into public.venue_owners (venue_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-000000000003', 'Manager', '+63 917 123 4567')$q$, 'one open claim per person per venue');
select pg_temp.expect_error($q$insert into public.venue_owners (venue_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-000000000002', 'Owner', '+63 917 123 4567')$q$, 'cannot claim an unpublished listing');
select pg_temp.expect_error($q$insert into public.venue_owners (venue_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Owner', 'call me')$q$, 'contact number must look like one');
insert into public.venue_owners (venue_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Manager', '(088) 856-1234');
select pg_temp.pass('a landline with an area code in brackets is accepted');
insert into public.venue_owners (proposed_venue, role_title, contact_phone)
  values ('{"name": "Bagong Kape", "address": "Divisoria, CDO"}', 'Owner', '09171234567');
select pg_temp.pass('a claim can request a new listing');
update public.venue_owners set proof_key = 'owner-proofs/' || id || '/permit.jpg' where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003';
do $$ begin assert (select proof_key from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') like 'owner-proofs/%/permit.jpg'; end $$;
select pg_temp.pass('claimant attaches proof to a pending claim');
select pg_temp.expect_error($q$update public.venue_owners set proof_key = 'splats/sonnys/v1.sog' where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'$q$, 'proof must be filed under its own claim');
do $$ begin assert not public.is_venue_owner('aaaaaaaa-0000-0000-0000-000000000003'); end $$;
update public.venues set name = 'Hijacked' where id = 'aaaaaaaa-0000-0000-0000-000000000003';
select pg_temp.expect_error($q$select public.review_owner_claim((select id from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'approved', null)$q$, 'only admins review claims');

reset role;
do $$ begin assert (select name from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Owned', 'pending owner edited venue'; end $$;
select pg_temp.pass('a pending owner cannot touch the venue');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin assert (select count(*) from public.venue_owners) = 0, 'alice sees bob claims'; end $$;
select pg_temp.pass('people cannot see other people''s claims');

-- Admin, who also claims a cafe of their own.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
insert into public.venue_owners (venue_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Owner', '+63 917 000 0000');
select pg_temp.expect_error($q$select public.review_owner_claim((select id from public.venue_owners where profile_id = '33333333-3333-3333-3333-333333333333'), 'approved', null)$q$, 'an admin cannot approve their own claim');
do $$ begin assert (select count(*) from public.venue_owners) = 4; end $$;
select pg_temp.pass('admins see every claim');
select public.review_owner_claim((select id from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'approved', 'Permit checked');
select public.review_owner_claim((select id from public.venue_owners where proposed_venue is not null), 'approved', null);
do $$ begin
  assert (select status from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'approved';
  assert (select reviewed_by from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = '33333333-3333-3333-3333-333333333333';
  assert (select is_published from public.venues where slug = 'bagong-kape') = false;
  assert (select v.slug from public.venue_owners o join public.venues v on v.id = o.venue_id where o.proposed_venue is not null) = 'bagong-kape';
end $$;
select pg_temp.pass('approving a new-listing claim creates an unpublished listing for it');
select pg_temp.expect_error($q$select public.review_owner_claim((select id from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'rejected', null)$q$, 'a reviewed claim is final');
select pg_temp.expect_error($q$select public.review_owner_claim((select id from public.venue_owners where profile_id = '33333333-3333-3333-3333-333333333333'), 'pending', null)$q$, 'a review approves or rejects');

-- Bob, now an approved owner of "Owned" and of the new listing.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$ begin
  assert public.is_venue_owner('aaaaaaaa-0000-0000-0000-000000000003');
  assert not public.is_venue_owner('aaaaaaaa-0000-0000-0000-000000000001');
end $$;
select pg_temp.pass('the owner of venue A is not an owner of venue B');
do $$ begin assert (select review_note from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Permit checked'; end $$;
select pg_temp.pass('claimants read the reviewer''s note');
do $$ begin assert (select count(*) from public.venues where slug = 'bagong-kape') = 1; end $$;
select pg_temp.pass('owners read their own unpublished listing');
select pg_temp.expect_error($q$insert into public.reviews (venue_id, rating) values ('aaaaaaaa-0000-0000-0000-000000000003', 5)$q$, 'owners cannot review their own venue');
select pg_temp.expect_error($q$update public.venue_owners set proof_key = 'owner-proofs/' || id || '/other.jpg' where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'$q$, 'proof is fixed once a claim is reviewed');

-- Alice owns nothing, so she can't read the owner list of Bob's venue.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin assert (select count(*) from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 0; end $$;
select pg_temp.pass('non-owners cannot read a venue''s owner list');

reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$insert into public.venue_owners (venue_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Owner', '+63 917 123 4567')$q$, 'signed-out visitors cannot file claims');
do $$ begin assert not public.is_venue_owner('aaaaaaaa-0000-0000-0000-000000000003'); end $$;
select pg_temp.pass('signed-out visitors own nothing');
reset role;

-- ---------- owner workflow: listing edits, amenity requests, events, occupancy, replies (PRD 4.4) ----------
-- Bob is the approved owner of "Owned" (aaaa…0003) from the block above.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
insert into public.reviews (venue_id, rating, body) values ('aaaaaaaa-0000-0000-0000-000000000003', 4, 'Nice patio');
select pg_temp.expect_error($q$select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000003', '{"menu": []}')$q$, 'non-owners cannot edit a listing');
select pg_temp.expect_error($q$select public.set_occupancy('aaaaaaaa-0000-0000-0000-000000000003', 'full')$q$, 'non-owners cannot set occupancy');
select pg_temp.expect_error($q$insert into public.venue_events (venue_id, title, starts_at, ends_at) values ('aaaaaaaa-0000-0000-0000-000000000003', 'Fake', now(), now() + interval '1 hour')$q$, 'non-owners cannot post events');
select pg_temp.expect_error($q$insert into public.review_replies (review_id, body) values ((select id from public.reviews where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'Thanks!')$q$, 'non-owners cannot reply to reviews');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000003',
  '{"menu": [{"name": "Latte", "price_php": 140, "section": "Coffee"}], "hours": {"mon": ["08:00", "20:00"], "fri": ["18:00", "02:00"], "sun": null}}');
do $$ begin
  assert (select menu -> 0 ->> 'name' from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Latte';
  assert (select hours -> 'fri' ->> 1 from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') = '02:00';
end $$;
select pg_temp.pass('an owner edits their menu and hours, including overnight');
select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000003', '{"hours": null}');
do $$ begin
  assert (select hours from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') is null;
  assert (select menu -> 0 ->> 'name' from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Latte';
end $$;
select pg_temp.pass('a patch changes only the fields it names');
select pg_temp.expect_error($q$select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000003', '{"name": "Renamed"}')$q$, 'owners cannot edit fields outside menu and hours');
select pg_temp.expect_error($q$select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000003', '{"amenities": {"wifi": {"value": true}}}')$q$, 'verified amenities cannot be edited directly');
select pg_temp.expect_error($q$select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000003', '{"menu": [{"name": "Latte", "price_php": "cheap"}]}')$q$, 'menu edits are validated');
select pg_temp.expect_error($q$select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000003', '{"hours": {"mon": ["8am", "8pm"]}}')$q$, 'hours edits are validated');
select pg_temp.expect_error($q$select public.owner_update_listing('aaaaaaaa-0000-0000-0000-000000000001', '{"menu": []}')$q$, 'the owner of venue A cannot edit venue B');
update public.venues set menu = '[]' where id = 'aaaaaaaa-0000-0000-0000-000000000003';

-- Amenity change requests
insert into public.amenity_change_requests (venue_id, amenity_key, entry) values ('aaaaaaaa-0000-0000-0000-000000000003', 'wifi', '{"value": true, "label": "Fibre, 100 Mbps"}');
do $$ begin assert (select status from public.amenity_change_requests where amenity_key = 'wifi') = 'pending'; end $$;
select pg_temp.pass('an owner requests a verified amenity change, pending review');
select pg_temp.expect_error($q$insert into public.amenity_change_requests (venue_id, amenity_key, entry) values ('aaaaaaaa-0000-0000-0000-000000000003', 'wifi', '{"value": false}')$q$, 'one pending request per amenity');
select pg_temp.expect_error($q$insert into public.amenity_change_requests (venue_id, amenity_key, entry) values ('aaaaaaaa-0000-0000-0000-000000000003', 'jacuzzi', '{"value": true}')$q$, 'requests must name a defined amenity');
select pg_temp.expect_error($q$insert into public.amenity_change_requests (venue_id, amenity_key, entry) values ('aaaaaaaa-0000-0000-0000-000000000003', 'power_outlets', '{"value": "lots"}')$q$, 'requested values are validated');
select pg_temp.expect_error($q$insert into public.amenity_change_requests (venue_id, amenity_key, entry) values ('aaaaaaaa-0000-0000-0000-000000000001', 'parking', '{"value": true}')$q$, 'owners cannot request changes for venues they do not own');
select pg_temp.expect_error($q$select public.review_amenity_change((select id from public.amenity_change_requests where amenity_key = 'wifi'), 'approved', null)$q$, 'owners cannot approve their own amenity requests');
insert into public.amenity_change_requests (venue_id, amenity_key, entry) values ('aaaaaaaa-0000-0000-0000-000000000003', 'outdoor', null);
select pg_temp.pass('an owner can request removing an amenity');

-- Events
insert into public.venue_events (venue_id, title, description, starts_at, ends_at)
  values ('aaaaaaaa-0000-0000-0000-000000000003', 'Open mic', 'Bring a song', now() + interval '1 day', now() + interval '1 day 3 hours');
select pg_temp.pass('an owner posts an event');
select pg_temp.expect_error($q$insert into public.venue_events (venue_id, title, starts_at, ends_at) values ('aaaaaaaa-0000-0000-0000-000000000003', 'Backwards', now(), now() - interval '1 hour')$q$, 'an event ends after it starts');
update public.venue_events set title = 'Open mic night' where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003';
do $$ begin assert (select title from public.venue_events where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Open mic night'; end $$;
select pg_temp.pass('an owner edits their event');
select pg_temp.expect_error($q$update public.venue_events set venue_id = 'aaaaaaaa-0000-0000-0000-000000000001'$q$, 'events cannot move to another venue');

-- Occupancy
select public.set_occupancy('aaaaaaaa-0000-0000-0000-000000000003', 'moderate');
select public.set_occupancy('aaaaaaaa-0000-0000-0000-000000000003', 'full');
do $$ begin
  assert (select level from public.venue_occupancy where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'full';
  assert (select expires_at - set_at from public.venue_occupancy where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = interval '3 hours';
end $$;
select pg_temp.pass('occupancy is one tap and expires three hours after it is set');
select pg_temp.expect_error($q$insert into public.venue_occupancy (venue_id, level, set_at) values ('aaaaaaaa-0000-0000-0000-000000000003', 'quiet', now() + interval '1 day')$q$, 'occupancy is set only through set_occupancy');

-- Review replies
insert into public.review_replies (review_id, body) values ((select id from public.reviews where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'Thanks for visiting!');
select pg_temp.pass('an owner replies to a review of their venue');
select pg_temp.expect_error($q$insert into public.review_replies (review_id, body) values ((select id from public.reviews where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'Again')$q$, 'one reply per review');
select pg_temp.expect_error($q$insert into public.review_replies (review_id, body) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Not my venue')$q$, 'owners cannot reply to reviews of other venues');

-- What the public sees
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  assert (select count(*) from public.venue_events where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 1;
  assert (select level from public.venue_occupancy where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'full';
  assert (select body from public.review_replies) = 'Thanks for visiting!';
  assert (select count(*) from public.amenity_change_requests) = 0;
end $$;
select pg_temp.pass('visitors see events, current occupancy and replies, not amenity requests');
do $$ begin assert (select menu -> 0 ->> 'name' from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Latte', 'direct update got through'; end $$;
select pg_temp.pass('owners cannot bypass the RPC with a direct update');

reset role;
update public.venue_occupancy set set_at = now() - interval '4 hours', expires_at = now() - interval '1 hour' where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003';
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin assert (select count(*) from public.venue_occupancy) = 0; end $$;
select pg_temp.pass('expired occupancy is not shown');

-- Admin reviews amenity requests
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
select public.review_amenity_change((select id from public.amenity_change_requests where amenity_key = 'wifi'), 'approved', 'Checked on the rescan');
select public.review_amenity_change((select id from public.amenity_change_requests where amenity_key = 'outdoor'), 'rejected', 'The patio is still there');
do $$ begin
  assert (select amenities -> 'wifi' ->> 'label' from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Fibre, 100 Mbps';
  assert (select status from public.amenity_change_requests where amenity_key = 'outdoor') = 'rejected';
end $$;
select pg_temp.pass('approving an amenity request updates the listing');
select pg_temp.expect_error($q$select public.review_amenity_change((select id from public.amenity_change_requests where amenity_key = 'wifi'), 'rejected', null)$q$, 'a reviewed amenity request is final');
reset role;

-- ---------- analytics (PRD 4.4): raw events private, owners get totals ----------
reset role;
set local role service_role;
insert into public.analytics_events (venue_id, type, session_id, props, occurred_at) values
  ('aaaaaaaa-0000-0000-0000-000000000003', 'profile_view',     'sess-aaaaaaaaaaaaaaaa', '{}', '2026-09-28 11:05+08'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'profile_view',     'sess-bbbbbbbbbbbbbbbb', '{"filters": ["wifi", "open247"]}', '2026-09-28 11:40+08'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'profile_view',     'sess-cccccccccccccccc', '{"filters": ["wifi"]}', '2026-09-29 19:10+08'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'profile_view',     'sess-dddddddddddddddd', '{}', '2026-09-29 19:20+08'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'walkthrough_open', 'sess-aaaaaaaaaaaaaaaa', '{}', '2026-09-28 11:06+08'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'directions_tap',   'sess-aaaaaaaaaaaaaaaa', '{}', '2026-09-28 11:08+08'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'search_appearance','sess-eeeeeeeeeeeeeeee', '{}', '2026-09-29 09:00+08'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'profile_view',     'sess-ffffffffffffffff', '{}', '2024-01-10 10:00+08'),
  ('aaaaaaaa-0000-0000-0000-000000000001', 'profile_view',     'sess-aaaaaaaaaaaaaaaa', '{}', '2026-09-28 12:00+08');
select pg_temp.pass('the Worker (service role) records events');
select pg_temp.expect_error($q$insert into public.analytics_events (venue_id, type, session_id) values ('aaaaaaaa-0000-0000-0000-000000000003', 'page_scroll', 'sess-aaaaaaaaaaaaaaaa')$q$, 'unknown event types are refused');
select pg_temp.expect_error($q$insert into public.analytics_events (venue_id, type, session_id) values ('aaaaaaaa-0000-0000-0000-000000000003', 'profile_view', 'x')$q$, 'session ids must look like one');

reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$insert into public.analytics_events (venue_id, type, session_id) values ('aaaaaaaa-0000-0000-0000-000000000003', 'profile_view', 'sess-aaaaaaaaaaaaaaaa')$q$, 'visitors cannot write events directly');
select pg_temp.expect_error($q$select public.venue_stats('aaaaaaaa-0000-0000-0000-000000000003', '2026-09-01', '2026-10-01')$q$, 'signed-out visitors get no stats');

-- Bob owns "Owned" (aaaa…0003).
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select pg_temp.expect_error($q$select count(*) from public.analytics_events$q$, 'owners cannot read raw events');
do $$
declare s jsonb := public.venue_stats('aaaaaaaa-0000-0000-0000-000000000003', '2026-09-01 00:00+08', '2026-10-01 00:00+08');
begin
  assert (s -> 'totals' ->> 'profile_view')::int = 4, 'profile views: ' || s::text;
  assert (s -> 'totals' ->> 'walkthrough_open')::int = 1;
  assert (s -> 'totals' ->> 'directions_tap')::int = 1;
  assert (s -> 'totals' ->> 'search_appearance')::int = 1;
  assert (s ->> 'conversion')::numeric = 0.25, 'conversion: ' || (s ->> 'conversion');
  -- Monday 28 Sep 2026, 11:00 Manila: two views. ISO weekday 1 = Monday.
  assert exists (select 1 from jsonb_array_elements(s -> 'peak') p where (p ->> 'dow')::int = 1 and (p ->> 'hour')::int = 11 and (p ->> 'count')::int = 2), 'peak: ' || (s -> 'peak')::text;
  assert (s -> 'filters' -> 0 ->> 'filter') = 'wifi' and (s -> 'filters' -> 0 ->> 'count')::int = 2, 'filters: ' || (s -> 'filters')::text;
  assert jsonb_array_length(s -> 'daily') = 2;
end $$;
select pg_temp.pass('an owner gets totals, conversion, peak hours (Manila time), top filters and a daily series');
select pg_temp.expect_error($q$select public.venue_stats('aaaaaaaa-0000-0000-0000-000000000001', '2026-09-01', '2026-10-01')$q$, 'the owner of venue A cannot read venue B''s stats');
select pg_temp.expect_error($q$select public.venue_stats('aaaaaaaa-0000-0000-0000-000000000003', '2025-01-01', '2026-10-01')$q$, 'stats cover at most a year per request');

-- Demand before sign-up: requests made before the venue's first owner was approved.
reset role;
insert into public.demand_requests (venue_id, device_id, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000003', 'device-dddddddddddddddd', now() - interval '30 days'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'device-eeeeeeeeeeeeeeee', now() + interval '1 day');
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$ begin assert (public.venue_stats('aaaaaaaa-0000-0000-0000-000000000003', now() - interval '7 days', now()) ->> 'demand_before_signup')::int = 1; end $$;
select pg_temp.pass('owners see how many visitors asked for a scan before they joined');

-- Admins can read any venue's stats.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin assert (public.venue_stats('aaaaaaaa-0000-0000-0000-000000000001', '2026-09-01 00:00+08', '2026-10-01 00:00+08') -> 'totals' ->> 'profile_view')::int = 1; end $$;
select pg_temp.pass('admins read any venue''s stats');

-- Retention: raw events older than 24 months become daily totals.
reset role;
select public.purge_old_analytics();
do $$ begin
  assert (select count(*) from public.analytics_events where occurred_at < now() - interval '24 months') = 0;
  assert (select count from public.analytics_daily where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003' and day = '2024-01-10' and type = 'profile_view') = 1;
  assert (select count(*) from public.analytics_events
          where venue_id in ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003')) = 9 - 1;
end $$;
select pg_temp.pass('events older than 24 months are kept only as daily totals');
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select pg_temp.expect_error($q$select count(*) from public.analytics_daily$q$, 'owners cannot read the rollup table directly');
reset role;

-- ---------- admin panel (PRD 4.5): venue management and moderation ----------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
insert into public.venues (slug, name, lat, lng, is_published) values ('new-cafe', 'New Cafe', 8.48, 124.64, false);
update public.venues set is_published = true, is_top_pick = true, amenities = '{"wifi": {"value": true, "label": "Fibre"}}' where slug = 'new-cafe';
do $$ begin assert (select is_published and is_top_pick from public.venues where slug = 'new-cafe'); end $$;
select pg_temp.pass('admins create, publish and feature a venue');
select pg_temp.expect_error($q$update public.venues set amenities = '{"wifi": {"value": "yes"}}' where slug = 'new-cafe'$q$, 'admin amenity edits are validated too');
update public.venues set splat_url = 'splats/new-cafe/v1.sog', splat_preview_url = 'splats/new-cafe/v1-preview.sog', scanned_at = now() where slug = 'new-cafe';
select pg_temp.pass('admins attach a scan and its preview');
update public.venues set is_published = false where slug = 'new-cafe';
update public.reviews set status = 'visible' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
do $$ begin assert (select status from public.reviews where id = 'bbbbbbbb-0000-0000-0000-000000000001') = 'visible'; end $$;
select pg_temp.pass('admins unhide a review');
update public.reviews set status = 'hidden' where id = 'bbbbbbbb-0000-0000-0000-000000000001';

-- Owners and visitors can't do admin work.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
update public.venues set is_published = true where slug = 'new-cafe';
update public.venues set is_top_pick = true where id = 'aaaaaaaa-0000-0000-0000-000000000003';
select pg_temp.expect_error($q$insert into public.venues (slug, name) values ('sneaky', 'Sneaky')$q$, 'non-admins cannot create venues');
update public.reviews set status = 'hidden' where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003';
reset role;
do $$ begin
  assert (select is_published from public.venues where slug = 'new-cafe') = false, 'owner published a venue';
  assert (select is_top_pick from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000003') = false, 'owner featured their venue';
end $$;
select pg_temp.pass('owners cannot publish or feature venues');
do $$ begin assert (select status from public.reviews where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'visible', 'owner hid a review'; end $$;
select pg_temp.pass('owners cannot hide reviews of their venue');

-- ---------- final review fixes ----------
-- 1. A review photo can only live under its own review, so nothing that
--    deletes "the review's photo" can be pointed at a scan or someone's proof.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$update public.reviews set photo_url = 'splats/sonnys/v1.sog' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$q$, 'a review photo cannot point at a scan');
select pg_temp.expect_error($q$update public.reviews set photo_url = 'reviews/cccccccc-0000-0000-0000-000000000009/x.jpg' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$q$, 'a review photo cannot point at another review''s folder');
select pg_temp.expect_error($q$update public.reviews set photo_url = 'reviews/bbbbbbbb-0000-0000-0000-000000000001/../../splats/x.sog' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$q$, 'a review photo cannot climb out of its folder');
update public.reviews set photo_url = 'reviews/bbbbbbbb-0000-0000-0000-000000000001/a.jpg' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select pg_temp.pass('a review photo under its own review is fine');

-- 2. Co-owners see each other's names and roles, never other claimants or phone numbers.
insert into public.venue_owners (venue_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-000000000003', 'Manager', '0918 999 0000');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$ begin
  assert (select count(*) from public.venue_owners where profile_id = '11111111-1111-1111-1111-111111111111') = 0, 'owner sees a pending claimant';
  assert (select count(*) from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 1, 'owner sees more than their own claim';
end $$;
select pg_temp.pass('owners cannot read other people''s claims on their venue');
do $$
declare names jsonb := (select jsonb_agg(to_jsonb(o)) from public.venue_owner_names('aaaaaaaa-0000-0000-0000-000000000003') o);
begin
  assert jsonb_array_length(names) = 1, names::text;
  assert names -> 0 ->> 'role_title' = 'Owner';
  assert not (names -> 0 ? 'contact_phone');
end $$;
select pg_temp.pass('owners see their approved co-owners by name and role only');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$select * from public.venue_owner_names('aaaaaaaa-0000-0000-0000-000000000003')$q$, 'non-owners cannot list a venue''s owners');

-- 6. Stats and demand resist scripted repeats.
reset role;
set local role service_role;
insert into public.analytics_events (venue_id, type, session_id, occurred_at) values ('aaaaaaaa-0000-0000-0000-000000000003', 'directions_tap', 'sess-dup0000000000000', '2026-09-29 10:05+08');
select pg_temp.expect_error($q$insert into public.analytics_events (venue_id, type, session_id, occurred_at) values ('aaaaaaaa-0000-0000-0000-000000000003', 'directions_tap', 'sess-dup0000000000000', '2026-09-29 10:50+08')$q$, 'one event per session, venue and type per hour');
insert into public.analytics_events (venue_id, type, session_id, occurred_at) values ('aaaaaaaa-0000-0000-0000-000000000003', 'directions_tap', 'sess-dup0000000000000', '2026-09-29 11:05+08');
select pg_temp.pass('the same session counts again in a later hour');
reset role;
insert into public.demand_requests (venue_id, device_id, ip_hash, created_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 'device-ffffffffffffffff', 'hash-old', now() - interval '3 days');
select public.purge_old_analytics();
do $$ begin assert (select ip_hash from public.demand_requests where device_id = 'device-ffffffffffffffff') is null; end $$;
select pg_temp.pass('demand network hashes are erased after two days');
reset role;

-- 7. Admin demand queue: totals per venue, admins only.
insert into public.demand_requests (venue_id, device_id, profile_id, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000002', 'device-q1aaaaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', now() - interval '2 days'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'device-q4aaaaaaaaaaaaaa', null, now() - interval '1 day'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'device-q2aaaaaaaaaaaaaa', null, now() - interval '20 days'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'device-q3aaaaaaaaaaaaaa', null, now() - interval '90 days');
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$
declare q record;
begin
  select * into q from public.admin_demand_queue() where slug = 'draft-cafe';
  assert q.total = 4, 'demand total';
  assert q.last_7_days = 2 and q.last_30_days = 3, 'demand windows';
  assert q.signed_in = 1, 'signed-in requests';
  assert not q.scanned and not q.has_owner, 'scan and owner flags';
  assert (select slug from public.admin_demand_queue() limit 1) = 'draft-cafe', 'busiest venue first';
end $$;
select pg_temp.pass('admins see demand totals per venue, busiest first');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$select * from public.admin_demand_queue()$q$, 'visitors cannot read the demand queue totals');
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$select * from public.admin_demand_queue()$q$, 'signed-out visitors cannot read the demand queue totals');
reset role;

-- 8. Manual billing: admins record, owners read their own, nobody deletes.
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
insert into public.venue_billing (venue_id, plan, monthly_fee_php, status, admin_note)
  values ('aaaaaaaa-0000-0000-0000-000000000003', 'Founder', 150, 'active', 'Paid by the manager, not the owner');
insert into public.billing_payments (venue_id, kind, amount_php, paid_on, method, reference, period_start, period_end) values
  ('aaaaaaaa-0000-0000-0000-000000000003', 'onboarding', 2000, '2026-10-01', 'gcash', 'GC-1001', null, null),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'subscription', 150, '2026-10-01', 'cash', null, '2026-10-01', '2026-10-31'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'subscription', 150, '2026-10-05', 'cash', 'typo', '2026-11-01', '2026-11-30');
do $$ begin assert (select updated_by from public.venue_billing where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = '33333333-3333-3333-3333-333333333333'; end $$;
select pg_temp.pass('admins set a plan and record payments');
select pg_temp.expect_error($q$insert into public.billing_payments (venue_id, kind, amount_php, paid_on, method) values ('aaaaaaaa-0000-0000-0000-000000000003', 'subscription', 150, '2026-10-01', 'cash')$q$, 'a subscription payment says which period it covers');
select pg_temp.expect_error($q$insert into public.billing_payments (venue_id, kind, amount_php, paid_on, method) values ('aaaaaaaa-0000-0000-0000-000000000003', 'other', 0, '2026-10-01', 'cash')$q$, 'a payment has a positive amount');
select pg_temp.expect_error($q$insert into public.billing_payments (venue_id, amount_php, paid_on, method, period_start, period_end) values ('aaaaaaaa-0000-0000-0000-000000000003', 150, '2026-10-01', 'cash', '2026-10-31', '2026-10-01')$q$, 'a period ends after it starts');
select pg_temp.expect_error($q$update public.billing_payments set voided_at = now() where reference = 'typo'$q$, 'voiding needs a reason');
update public.billing_payments set voided_at = now(), void_reason = 'Recorded twice' where reference = 'typo';
select pg_temp.pass('admins void a payment with a reason');
select pg_temp.expect_error($q$update public.billing_payments set voided_at = null, void_reason = null where reference = 'typo'$q$, 'a voided payment stays voided');
select pg_temp.expect_error($q$update public.billing_payments set amount_php = 999 where reference = 'GC-1001'$q$, 'payment amounts cannot be edited');
select pg_temp.expect_error($q$delete from public.billing_payments$q$, 'payments cannot be deleted');
do $$
declare o record;
begin
  select * into o from public.admin_billing_overview() where slug = 'owned-cafe';
  assert o.plan = 'Founder' and o.status = 'active', 'overview plan';
  assert o.paid_through = '2026-10-31', 'voided payments do not count toward paid-through';
  assert o.total_paid_php = 2150, 'voided payments do not count toward the total';
end $$;
select pg_temp.pass('the admin overview ignores voided payments');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$
declare b jsonb := public.owner_billing('aaaaaaaa-0000-0000-0000-000000000003');
begin
  assert b -> 'plan' ->> 'plan' = 'Founder';
  assert not (b -> 'plan' ? 'admin_note'), 'owners never see the admin note';
  assert b ->> 'paid_through' = '2026-10-31';
  assert jsonb_array_length(b -> 'payments') = 2, 'owners see valid payments only';
  assert (select count(*) from public.billing_payments) = 0, 'owners read payments directly';
  assert (select count(*) from public.venue_billing) = 0, 'owners read the billing row directly';
end $$;
select pg_temp.pass('owners see their plan and valid payments, without admin notes');
select pg_temp.expect_error($q$insert into public.billing_payments (venue_id, kind, amount_php, paid_on, method) values ('aaaaaaaa-0000-0000-0000-000000000003', 'other', 150, '2026-10-01', 'cash')$q$, 'owners cannot record payments');
update public.venue_billing set status = 'cancelled';
reset role;
do $$ begin assert (select status from public.venue_billing where venue_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'active', 'owner changed their plan'; end $$;
select pg_temp.pass('owners cannot change their plan (0 rows updated)');
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select pg_temp.expect_error($q$select public.admin_billing_overview()$q$, 'owners cannot see the billing overview');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$select public.owner_billing('aaaaaaaa-0000-0000-0000-000000000003')$q$, 'non-owners cannot see a venue''s billing');
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$select public.owner_billing('aaaaaaaa-0000-0000-0000-000000000003')$q$, 'signed-out visitors cannot see billing');
select pg_temp.expect_error($q$select count(*) from public.billing_payments$q$, 'signed-out visitors cannot read payments');
reset role;

-- ---------- visitor amenity checks ----------
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$select count(*) from public.amenity_reports$q$, 'signed-out visitors cannot read reports');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict) values ('aaaaaaaa-0000-0000-0000-000000000001', 'wifi', 'confirm')$q$, 'signed-out visitors cannot report amenities');
do $$ begin assert (select count(*) from public.amenity_confirmations('aaaaaaaa-0000-0000-0000-000000000001')) = 0; end $$;
select pg_temp.pass('public confirmation counts reveal no visitor records');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
insert into public.amenity_reports (venue_id, amenity_key, verdict)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'wifi', 'confirm');
do $$ begin assert (select count(*) from public.amenity_reports) = 1; end $$;
select pg_temp.pass('visitor confirms a listed amenity and reads their own report');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict) values ('aaaaaaaa-0000-0000-0000-000000000001', 'wifi', 'confirm')$q$, 'one open report per person and amenity');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict, comment) values ('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'confirm', 'note')$q$, 'confirmations cannot contain a comment');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict) values ('aaaaaaaa-0000-0000-0000-000000000002', 'wifi', 'confirm')$q$, 'draft venues cannot be reported');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict) values ('aaaaaaaa-0000-0000-0000-000000000001', 'jacuzzi', 'dispute')$q$, 'undefined amenities cannot be reported');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict) values ('aaaaaaaa-0000-0000-0000-000000000001', 'outdoor_seating', 'dispute')$q$, 'amenities absent from the listing cannot be reported');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict, comment) values ('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'dispute', repeat('x', 301))$q$, 'dispute comments have a 300 character limit');
select pg_temp.expect_error($q$insert into public.amenity_reports (venue_id, amenity_key, verdict, profile_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'dispute', '22222222-2222-2222-2222-222222222222')$q$, 'visitor cannot choose the report profile');
update public.amenity_reports set status = 'resolved';
do $$ begin assert (select count(*) from public.amenity_reports where status = 'open') = 1; end $$;
select pg_temp.pass('visitor cannot resolve reports (0 rows updated)');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$ begin assert (select count(*) from public.amenity_reports) = 0; end $$;
select pg_temp.pass('visitors cannot read another person''s report');
insert into public.amenity_reports (venue_id, amenity_key, verdict, comment)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'dispute', 'The outlet count may have changed');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin assert (select count(*) from public.amenity_reports) = 2; end $$;
select pg_temp.pass('admin sees the report queue');
update public.amenity_reports set status = 'resolved', resolved_by = auth.uid(), resolved_at = now(), resolution_note = 'Checked'
  where amenity_key = 'power_outlets';
select pg_temp.expect_error($q$update public.amenity_reports set verdict = 'confirm' where amenity_key = 'power_outlets'$q$, 'admin cannot rewrite a visitor verdict');

reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare c record;
begin
  select * into c from public.amenity_confirmations('aaaaaaaa-0000-0000-0000-000000000001') where amenity_key = 'wifi';
  assert c.confirmations = 1 and c.last_confirmed_at is not null;
  assert (select count(*) from public.amenity_confirmations('aaaaaaaa-0000-0000-0000-000000000002')) = 0;
end $$;
select pg_temp.pass('anon sees only recent aggregate counts for published venues');
reset role;
update public.amenity_reports set created_at = now() - interval '91 days' where amenity_key = 'wifi';
set local role anon;
do $$ begin assert (select count(*) from public.amenity_confirmations('aaaaaaaa-0000-0000-0000-000000000001')) = 0; end $$;
select pg_temp.pass('confirmations older than 90 days are excluded');
reset role;

-- 9. Admin review of visitor amenity reports: close every open dispute for
-- one venue amenity at once, stamped with who closed it.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
insert into public.amenity_reports (venue_id, amenity_key, verdict, comment)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'dispute', 'Only 3 outlets now');
select pg_temp.expect_error($q$select public.admin_resolve_amenity_reports('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'resolved', null)$q$, 'visitors cannot close amenity reports');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
insert into public.amenity_reports (venue_id, amenity_key, verdict)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'dispute');
insert into public.amenity_reports (venue_id, amenity_key, verdict)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'wifi', 'dispute');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
select pg_temp.expect_error($q$select public.admin_resolve_amenity_reports('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'open', null)$q$, 'reports close as resolved or dismissed only');
select pg_temp.expect_error($q$select public.admin_resolve_amenity_reports('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'resolved', repeat('x', 501))$q$, 'resolution notes have a 500 character limit');
do $$
declare n integer := public.admin_resolve_amenity_reports('aaaaaaaa-0000-0000-0000-000000000001', 'power_outlets', 'resolved', '  Listing updated after a call  ');
begin
  assert n = 2, 'closes both open disputes';
  assert (select count(*) from public.amenity_reports where amenity_key = 'power_outlets' and status = 'open') = 0;
  assert (select count(*) from public.amenity_reports where amenity_key = 'power_outlets' and status = 'resolved' and resolved_by = '33333333-3333-3333-3333-333333333333' and resolved_at is not null and resolution_note = 'Listing updated after a call') = 2;
  assert (select status from public.amenity_reports where amenity_key = 'wifi' and verdict = 'dispute') = 'open', 'other amenities untouched';
  assert (select status from public.amenity_reports where amenity_key = 'wifi' and verdict = 'confirm') = 'open', 'confirmations untouched';
end $$;
select pg_temp.pass('admins close all open disputes for one amenity, and nothing else');
do $$ begin
  assert public.admin_resolve_amenity_reports('aaaaaaaa-0000-0000-0000-000000000001', 'wifi', 'dismissed', '') = 1;
  assert (select resolution_note from public.amenity_reports where amenity_key = 'wifi' and verdict = 'dispute') is null, 'blank note stored as null';
  assert public.admin_resolve_amenity_reports('aaaaaaaa-0000-0000-0000-000000000001', 'wifi', 'dismissed', null) = 0, 'nothing left to close';
end $$;
select pg_temp.pass('admins dismiss a report without a note');
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$select public.admin_resolve_amenity_reports('aaaaaaaa-0000-0000-0000-000000000001', 'wifi', 'resolved', null)$q$, 'signed-out visitors cannot close amenity reports');
reset role;

-- Editing published setup updates the public view atomically without
-- replacing the immutable scan asset.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$select public.update_published_scan_experience('dddddddd-0000-4000-8000-000000000002', '{}'::jsonb)$q$, 'visitors cannot edit a published scan');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
select pg_temp.expect_error($q$select public.update_published_scan_experience('dddddddd-0000-4000-8000-000000000002', '{}'::jsonb)$q$, 'invalid live setup is rejected');
select public.update_published_scan_experience('dddddddd-0000-4000-8000-000000000002',
  '{"rotation":[187,0,-5],"start":{"position":[0.2,1,0],"rotation":[0,15,0]},"walkable":[[0,0],[2,0],[0,2]],"stops":[]}'::jsonb);
do $$ begin
  assert (select experience from public.venue_scans where id = 'dddddddd-0000-4000-8000-000000000002') =
    (select scan_experience from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000001');
  assert (select splat_url from public.venues where id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'splats/pub-cafe/v2.sog';
  assert (select status from public.venue_scans where id = 'dddddddd-0000-4000-8000-000000000002') = 'published';
end $$;
select pg_temp.pass('admin edits live setup without replacing scan file');
reset role;

-- Reviews past 100 (BEA-18): the count and average come from
-- venue_review_summary over every visible review, not the first 100 rows.
-- 160 reviewers on a fresh cafe; every tenth review is hidden, ratings cycle 1..5.
insert into public.venues (id, slug, name, is_published) values ('aaaaaaaa-0000-0000-0000-0000000000b1', 'busy-cafe', 'Busy', true);
insert into auth.users (id, email, aud, role)
  select ('cccccccc-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'r' || n || '@test', 'authenticated', 'authenticated'
  from generate_series(1, 160) n;
insert into public.reviews (venue_id, author_id, rating, status, created_at)
  select 'aaaaaaaa-0000-0000-0000-0000000000b1', ('cccccccc-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
         (n % 5) + 1, case when n % 10 = 0 then 'hidden' else 'visible' end::public.review_status,
         now() - n * interval '1 hour'
  from generate_series(1, 160) n;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare s record;
begin
  select * into s from public.venue_review_summary('aaaaaaaa-0000-0000-0000-0000000000b1');
  assert s.review_count = 144, format('count %s', s.review_count);
  assert s.average = (select round(avg((n % 5) + 1)::numeric, 1) from generate_series(1, 160) n where n % 10 <> 0), format('average %s', s.average);
  assert (select count(*) from public.reviews where venue_id = 'aaaaaaaa-0000-0000-0000-0000000000b1') = 144;
end $$;
select pg_temp.pass('review summary counts and averages all 144 visible reviews past 100');
reset role;
-- The author of a hidden review still reads it, but it isn't counted.
set local role authenticated;
set local request.jwt.claims = '{"sub":"cccccccc-0000-0000-0000-000000000150","role":"authenticated"}';
do $$ begin
  assert (select review_count from public.venue_review_summary('aaaaaaaa-0000-0000-0000-0000000000b1')) = 144;
  assert (select status from public.reviews where author_id = 'cccccccc-0000-0000-0000-000000000150') = 'hidden';
end $$;
select pg_temp.pass('own hidden review readable by its author but not counted');
reset role;
do $$ begin
  assert (select review_count from public.venue_review_summary('aaaaaaaa-0000-0000-0000-000000000002')) = 0;
  assert (select average from public.venue_review_summary('aaaaaaaa-0000-0000-0000-000000000002')) is null;
end $$;
select pg_temp.pass('review summary of a cafe without reviews is zero with no average');

-- Platform settings: one row, readable by everyone, changed only by admins.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  assert (select count(*) from public.platform_settings) = 1, 'anon should see the one settings row';
  assert (select in_app_directions from public.platform_settings) = false, 'in-app directions should start off';
end $$;
select pg_temp.expect_error($q$update public.platform_settings set in_app_directions = true$q$, 'anon cannot change platform settings');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
update public.platform_settings set in_app_directions = true;
do $$ begin assert (select in_app_directions from public.platform_settings) = false, 'a visitor changed platform settings'; end $$;
select pg_temp.pass('visitors cannot change platform settings');
select pg_temp.expect_error($q$insert into public.platform_settings (id) values (true)$q$, 'nobody can add a second settings row');
select pg_temp.expect_error($q$delete from public.platform_settings$q$, 'visitors cannot delete the settings row');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
update public.platform_settings set in_app_directions = true;
do $$ begin
  assert (select in_app_directions from public.platform_settings) = true, 'admin could not turn in-app directions on';
  assert (select updated_by from public.platform_settings) = '33333333-3333-3333-3333-333333333333', 'updated_by not stamped';
end $$;
select pg_temp.pass('admins change platform settings');
select pg_temp.expect_error($q$update public.platform_settings set updated_by = null$q$, 'only the flag columns are writable');
update public.platform_settings set google_maps = true, other_cafes = true;
do $$ begin assert (select google_maps and other_cafes from public.platform_settings), 'admin could not turn the Google map switches on'; end $$;
select pg_temp.pass('admins change the Google map switches');
reset role;

-- ---------- Points system (2026-12-06) ----------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('44444444-4444-4444-4444-444444444444', 'd@test', '{"full_name":"Dana Cruz"}', 'authenticated', 'authenticated'),
  ('55555555-5555-5555-5555-555555555555', 'e@test', '{"full_name":"Eli"}', 'authenticated', 'authenticated');
insert into public.venues (id, slug, name, is_published) values
  ('aaaaaaaa-0000-0000-0000-000000000099', 'points-cafe', 'Points Cafe', true);
create function pg_temp.bal(u uuid) returns integer language sql as $$
  select coalesce(sum(amount), 0)::integer from public.point_events where user_id = u $$;
grant execute on function pg_temp.bal(uuid) to authenticated;

-- Off by default: reviews earn nothing.
set local role authenticated;
set local request.jwt.claims = '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}';
insert into public.reviews (venue_id, rating) values ('aaaaaaaa-0000-0000-0000-000000000099', 4);
delete from public.reviews where author_id = '55555555-5555-5555-5555-555555555555';
reset role;
do $$ begin assert pg_temp.bal('55555555-5555-5555-5555-555555555555') = 0, 'points were given while off'; end $$;
select pg_temp.pass('points off: nothing is earned');

update public.platform_settings set points_enabled = true, vouchers_enabled = true;

-- Dana: first review of the cafe earns review + first-review bonus, a photo adds more.
set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}';
insert into public.reviews (venue_id, rating, body) values ('aaaaaaaa-0000-0000-0000-000000000099', 5, 'Lovely');
do $$ begin assert pg_temp.bal('44444444-4444-4444-4444-444444444444') = 50, 'review + first review should be 50'; end $$;
update public.reviews set photo_url = 'reviews/' || id::text || '/a.jpg' where author_id = '44444444-4444-4444-4444-444444444444';
do $$ begin assert pg_temp.bal('44444444-4444-4444-4444-444444444444') = 60, 'photo should add 10'; end $$;
select pg_temp.pass('a first review with a photo earns 20 + 30 + 10');
select pg_temp.expect_error($q$insert into public.point_events (user_id, amount, reason) values ('44444444-4444-4444-4444-444444444444', 999, 'admin_adjustment')$q$, 'visitors cannot write points');
select pg_temp.expect_error($q$select public.award_points('44444444-4444-4444-4444-444444444444', 'review', gen_random_uuid())$q$, 'visitors cannot call award_points');
select pg_temp.expect_error($q$select public.admin_adjust_points('44444444-4444-4444-4444-444444444444', 500, 'x')$q$, 'visitors cannot adjust points');

-- Delete and post again: points come back off, the repost earns nothing.
delete from public.reviews where author_id = '44444444-4444-4444-4444-444444444444';
do $$ begin assert pg_temp.bal('44444444-4444-4444-4444-444444444444') = 0, 'deleting should take the 60 back'; end $$;
insert into public.reviews (venue_id, rating, body) values ('aaaaaaaa-0000-0000-0000-000000000099', 5, 'Again');
update public.reviews set photo_url = 'reviews/' || id::text || '/b.jpg' where author_id = '44444444-4444-4444-4444-444444444444';
do $$ begin assert pg_temp.bal('44444444-4444-4444-4444-444444444444') = 0, 'repost earned points'; end $$;
select pg_temp.pass('delete takes points back; posting again at the cafe earns nothing');
do $$ begin assert exists (select 1 from public.user_badges where user_id = '44444444-4444-4444-4444-444444444444' and badge_id = 'first_review'); end $$;
select pg_temp.pass('first review badge earned');

-- Eli reviews second: no first-review bonus. An admin hides it: points come back off.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}';
insert into public.reviews (venue_id, rating) values ('aaaaaaaa-0000-0000-0000-000000000099', 3);
do $$ begin assert pg_temp.bal('55555555-5555-5555-5555-555555555555') = 20, 'second reviewer should get only 20'; end $$;
select pg_temp.pass('no first-review bonus once a cafe has reviews');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
update public.reviews set status = 'hidden' where author_id = '55555555-5555-5555-5555-555555555555';
do $$ begin assert pg_temp.bal('55555555-5555-5555-5555-555555555555') = 0, 'hidden review kept its points'; end $$;
select pg_temp.pass('hiding a review takes its points back');

-- Admin: rules, adjustments, search.
update public.point_rules set points = 25 where reason = 'review';
do $$ begin assert (select points from public.point_rules where reason = 'review') = 25; end $$;
select pg_temp.pass('admins change point values');
do $$ begin assert public.admin_adjust_points('44444444-4444-4444-4444-444444444444', 300, 'Beta tester') = 300; end $$;
do $$ begin assert (select count(*) from public.admin_find_visitors('dana')) = 1; end $$;
do $$ begin assert (select visitors from public.admin_points_week()) >= 1; end $$;
select pg_temp.pass('admins adjust points, find visitors and see the week');
select pg_temp.expect_error($q$select public.admin_adjust_points('44444444-4444-4444-4444-444444444444', 0, null)$q$, 'adjustments cannot be zero');
insert into public.vouchers (venue_id, title, cost, stock) values
  ('aaaaaaaa-0000-0000-0000-000000000099', 'Free coffee', 200, 1),
  ('aaaaaaaa-0000-0000-0000-000000000099', 'Pastry', 50, 10);
select pg_temp.pass('admins add vouchers');
reset role;

-- Visitors: rules read-only, no vouchers of their own.
set local role authenticated;
set local request.jwt.claims = '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}';
update public.point_rules set points = 999;
do $$ begin assert (select max(points) from public.point_rules) < 999, 'a visitor changed point values'; end $$;
select pg_temp.expect_error($q$insert into public.vouchers (venue_id, title, cost, stock) values ('aaaaaaaa-0000-0000-0000-000000000099', 'Mine', 1, 1)$q$, 'visitors cannot add vouchers');
select pg_temp.expect_error($q$select * from public.redeem_voucher((select id from public.vouchers where title = 'Free coffee'))$q$, 'not enough points to redeem');
select pg_temp.expect_error($q$select * from public.use_voucher_code('aaaaaaaa-0000-0000-0000-000000000099', 'ABC-DEF')$q$, 'visitors cannot check cafe codes');
select pg_temp.pass('visitors cannot change rules or vouchers');

-- Dana redeems: points go down, asking again returns the same running code, stock runs out.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}';
create temp table r1 as select * from public.redeem_voucher((select id from public.vouchers where title = 'Free coffee'));
do $$ begin
  assert (select balance from r1) = 100, 'redeem should leave 100';
  assert (select code from r1) ~ '^[A-Z2-9]{3}-[A-Z2-9]{3}$';
  assert (select code from public.redeem_voucher((select id from public.vouchers where title = 'Free coffee'))) = (select code from r1), 'second redeem made a new code';
  assert pg_temp.bal('44444444-4444-4444-4444-444444444444') = 100, 'second redeem charged again';
end $$;
select pg_temp.pass('redeeming spends points once and keeps one running code');
reset role;
insert into public.point_events (user_id, amount, reason) values ('55555555-5555-5555-5555-555555555555', 500, 'admin_adjustment');
set local role authenticated;
set local request.jwt.claims = '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}';
select pg_temp.expect_error($q$select * from public.redeem_voucher((select id from public.vouchers where title = 'Free coffee'))$q$, 'all claimed when stock is used up');

-- The cafe (here an admin) checks the code: once ok, then used.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ declare c text := (select code from r1); begin
  assert (select status from public.use_voucher_code('aaaaaaaa-0000-0000-0000-000000000099', lower(replace(c, '-', '')))) = 'ok', 'valid code refused';
  assert (select visitor from public.use_voucher_code('aaaaaaaa-0000-0000-0000-000000000002', c)) is null;
  assert (select status from public.use_voucher_code('aaaaaaaa-0000-0000-0000-000000000099', c)) = 'used', 'code worked twice';
  assert (select status from public.use_voucher_code('aaaaaaaa-0000-0000-0000-000000000099', 'ZZZ-ZZZ')) = 'not_found';
  assert (select used from public.venue_voucher_stats('aaaaaaaa-0000-0000-0000-000000000099') where title = 'Free coffee') = 1;
end $$;
select pg_temp.pass('codes work once, only at their own cafe');

-- An unused code that runs out gives the points back.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}';
select code from public.redeem_voucher((select id from public.vouchers where title = 'Pastry'));
do $$ begin assert pg_temp.bal('44444444-4444-4444-4444-444444444444') = 50; end $$;
reset role;
update public.voucher_redemptions set expires_at = now() - interval '1 minute'
 where voucher_id = (select id from public.vouchers where title = 'Pastry');
set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}';
do $$ begin
  assert public.settle_my_vouchers() = 1;
  assert public.settle_my_vouchers() = 0, 'refunded twice';
  assert pg_temp.bal('44444444-4444-4444-4444-444444444444') = 100, 'expired code not refunded';
end $$;
select pg_temp.pass('expired codes give the points back once');
reset role;

-- Daily limits.
do $$ begin
  for i in 1..7 loop perform public.award_points('55555555-5555-5555-5555-555555555555', 'amenity_confirm', gen_random_uuid()); end loop;
  assert (select count(*) from public.point_events where user_id = '55555555-5555-5555-5555-555555555555' and reason = 'amenity_confirm') = 5, 'daily limit not applied';
end $$;
select pg_temp.pass('daily limits cap an action');
update public.platform_settings set points_enabled = false, vouchers_enabled = false;

-- ---------- Monthly summary (2026-12-07): owners see their own month vs the last ----------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('66666666-6666-6666-6666-666666666666', 'f@test', '{"full_name":"Fe"}', 'authenticated', 'authenticated'),
  ('77777777-7777-7777-7777-777777777777', 'g@test', '{"full_name":"Gio"}', 'authenticated', 'authenticated');
insert into public.venues (id, slug, name, is_published, amenities) values
  ('aaaaaaaa-0000-0000-0000-000000000098', 'summary-cafe', 'Summary Cafe', true, '{"wifi": {"value": true}}');
insert into public.venue_owners (venue_id, profile_id, role_title, contact_phone, status, reviewed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000098', '66666666-6666-6666-6666-666666666666', 'Owner', '+63 917 123 4567', 'approved', now());
-- November 2026 (Manila) against October. Saturday 7 Nov afternoon is busiest.
insert into public.analytics_events (venue_id, type, session_id, props, occurred_at) values
  ('aaaaaaaa-0000-0000-0000-000000000098', 'profile_view', 'sess-sum1aaaaaaaaaaaa', '{"filters": ["wifi"]}', '2026-11-07 13:10+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', 'profile_view', 'sess-sum2aaaaaaaaaaaa', '{"filters": ["wifi", "outlets"]}', '2026-11-07 14:10+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', 'profile_view', 'sess-sum3aaaaaaaaaaaa', '{"filters": ["wifi"]}', '2026-11-07 15:10+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', 'profile_view', 'sess-sum4aaaaaaaaaaaa', '{"filters": ["wifi"]}', '2026-11-07 16:10+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', 'profile_view', 'sess-sum5aaaaaaaaaaaa', '{}', '2026-11-10 09:00+08'),
  -- Just after midnight on 1 Nov in Manila (still 31 Oct in UTC): November.
  ('aaaaaaaa-0000-0000-0000-000000000098', 'profile_view', 'sess-sum6aaaaaaaaaaaa', '{}', '2026-11-01 00:30+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', 'directions_tap', 'sess-sum1aaaaaaaaaaaa', '{}', '2026-11-07 13:15+08'),
  -- Just before midnight on 31 Oct in Manila: October.
  ('aaaaaaaa-0000-0000-0000-000000000098', 'profile_view', 'sess-sum7aaaaaaaaaaaa', '{}', '2026-10-31 23:30+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', 'directions_tap', 'sess-sum7aaaaaaaaaaaa', '{}', '2026-10-03 10:00+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', 'directions_tap', 'sess-sum8aaaaaaaaaaaa', '{}', '2026-10-04 10:00+08');
insert into public.reviews (venue_id, author_id, rating, status, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000098', '66666666-6666-6666-6666-666666666666', 4, 'visible', '2026-10-10 12:00+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', '77777777-7777-7777-7777-777777777777', 5, 'visible', '2026-11-05 12:00+08'),
  ('aaaaaaaa-0000-0000-0000-000000000098', '11111111-1111-1111-1111-111111111111', 1, 'hidden', '2026-11-06 12:00+08');
insert into public.saved_venues (profile_id, venue_id, created_at) values
  ('66666666-6666-6666-6666-666666666666', 'aaaaaaaa-0000-0000-0000-000000000098', '2026-11-02 12:00+08'),
  ('77777777-7777-7777-7777-777777777777', 'aaaaaaaa-0000-0000-0000-000000000098', '2026-11-03 12:00+08');
insert into public.amenity_reports (venue_id, amenity_key, verdict, profile_id, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000098', 'wifi', 'confirm', '66666666-6666-6666-6666-666666666666', '2026-11-04 12:00+08');
insert into public.amenity_reports (venue_id, amenity_key, verdict, comment, profile_id, created_at) values
  ('aaaaaaaa-0000-0000-0000-000000000098', 'wifi', 'dispute', 'Down today', '77777777-7777-7777-7777-777777777777', '2026-11-04 13:00+08');
insert into public.vouchers (id, venue_id, title, cost, stock) values
  ('cccccccc-0000-0000-0000-000000000098', 'aaaaaaaa-0000-0000-0000-000000000098', 'Summary coffee', 10, 5);
insert into public.voucher_redemptions (voucher_id, user_id, code, points, expires_at, used_at) values
  ('cccccccc-0000-0000-0000-000000000098', '77777777-7777-7777-7777-777777777777', 'SUM-222', 10, '2026-11-10 12:15+08', '2026-11-10 12:05+08');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select pg_temp.expect_error($q$select public.venue_monthly_summary('aaaaaaaa-0000-0000-0000-000000000098', '2026-11-01')$q$, 'signed-out visitors get no monthly summary');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$select public.venue_monthly_summary('aaaaaaaa-0000-0000-0000-000000000098', '2026-11-01')$q$, 'visitors cannot read a cafe''s monthly summary');
select pg_temp.expect_error($q$select public.venue_month_numbers('aaaaaaaa-0000-0000-0000-000000000098', '2026-11-01', '2026-12-01')$q$, 'the inner month numbers function is not callable');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select pg_temp.expect_error($q$select public.venue_monthly_summary('aaaaaaaa-0000-0000-0000-000000000098', '2026-11-01')$q$, 'the owner of another cafe cannot read this one''s summary');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}';
do $$
declare s jsonb := public.venue_monthly_summary('aaaaaaaa-0000-0000-0000-000000000098', '2026-11-18');
begin
  assert s ->> 'month' = '2026-11-01', 'month: ' || (s ->> 'month');
  assert s ->> 'first_month' = '2026-10-01', 'first month: ' || coalesce(s ->> 'first_month', 'null');
  assert (s -> 'this' ->> 'profile_view')::int = 6, 'this views: ' || (s -> 'this')::text;
  assert (s -> 'last' ->> 'profile_view')::int = 1, 'last views: ' || (s -> 'last')::text;
  assert (s -> 'this' ->> 'directions_tap')::int = 1 and (s -> 'last' ->> 'directions_tap')::int = 2;
  assert (s -> 'this' ->> 'reviews')::int = 1 and (s -> 'this' ->> 'review_average')::numeric = 5, 'reviews: ' || (s -> 'this')::text;
  assert (s -> 'last' ->> 'reviews')::int = 1 and (s -> 'last' ->> 'review_average')::numeric = 4;
  assert (s -> 'rating_now' ->> 'average')::numeric = 4.5 and (s -> 'rating_now' ->> 'count')::int = 2, 'rating now: ' || (s -> 'rating_now')::text;
  assert (s -> 'rating_before' ->> 'average')::numeric = 4 and (s -> 'rating_before' ->> 'count')::int = 1;
  assert (s -> 'this' ->> 'saves')::int = 2 and (s -> 'last' ->> 'saves')::int = 0;
  assert (s -> 'this' ->> 'amenity_confirms')::int = 1 and (s -> 'this' ->> 'amenity_disputes')::int = 1;
  assert (s -> 'this' ->> 'vouchers_used')::int = 1 and (s -> 'last' ->> 'vouchers_used')::int = 0;
  assert (s -> 'busiest' ->> 'dow')::int = 6 and s -> 'busiest' ->> 'block' = 'afternoon' and (s -> 'busiest' ->> 'count')::int = 4, 'busiest: ' || coalesce((s -> 'busiest')::text, 'null');
  assert s -> 'filters' -> 0 ->> 'filter' = 'wifi' and (s -> 'filters' -> 0 ->> 'count')::int = 4, 'filters: ' || (s -> 'filters')::text;
  assert jsonb_array_length(s -> 'filters') = 2;
end $$;
select pg_temp.pass('an owner gets this month against last month, in Manila months');
do $$
declare s jsonb := public.venue_monthly_summary('aaaaaaaa-0000-0000-0000-000000000098', '2026-10-01');
begin
  assert (s -> 'this' ->> 'profile_view')::int = 1;
  assert coalesce(s -> 'busiest', 'null'::jsonb) = 'null'::jsonb, 'busiest shown under 5 views: ' || (s -> 'busiest')::text;
end $$;
select pg_temp.pass('no busiest time with fewer than 5 profile views');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin assert (public.venue_monthly_summary('aaaaaaaa-0000-0000-0000-000000000098', '2026-11-01') -> 'this' ->> 'saves')::int = 2; end $$;
select pg_temp.pass('admins read any cafe''s monthly summary');
reset role;

-- ---------- events kind and the blog (2026-12-06) ----------
insert into public.blog_posts (id, slug, title, type, author, body, status, published_at) values
  ('dddddddd-0000-0000-0000-000000000001', 'smoke-published', 'A published post', 'guide', 'Maria', 'Hello', 'published', now() - interval '1 hour'),
  ('dddddddd-0000-0000-0000-000000000002', 'smoke-draft', 'A draft post here', 'guide', 'Maria', 'Hello', 'draft', null),
  ('dddddddd-0000-0000-0000-000000000003', 'smoke-scheduled', 'A post for later', 'guide', 'Maria', 'Hello', 'published', now() + interval '1 day');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  assert (select count(*) from public.blog_posts where slug like 'smoke-%') = 1, 'anon sees only the published post';
end $$;
select pg_temp.pass('signed-out visitors see published posts only, not drafts or scheduled ones');
select pg_temp.expect_error($q$insert into public.blog_posts (slug, title, author) values ('anon-post', 'Anon writes a post', 'Anon')$q$, 'signed-out visitors cannot write posts');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$insert into public.blog_posts (slug, title, author) values ('visitor-post', 'A visitor writes a post', 'Alice')$q$, 'visitors cannot write posts');
do $$ begin
  update public.blog_posts set title = 'Changed by a visitor' where id = 'dddddddd-0000-0000-0000-000000000001';
  assert (select title from public.blog_posts where id = 'dddddddd-0000-0000-0000-000000000001') = 'A published post', 'visitor edit went through';
  assert (select count(*) from public.blog_posts where slug like 'smoke-%') = 1, 'visitors see only the published post';
end $$;
select pg_temp.pass('visitors cannot edit posts or read drafts');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin
  assert (select count(*) from public.blog_posts where slug like 'smoke-%') = 3, 'admins see every post';
  insert into public.blog_posts (slug, title, author, status, published_at) values ('admin-post', 'An admin writes a post', 'Visita', 'published', now());
  update public.blog_posts set status = 'published', published_at = now() where id = 'dddddddd-0000-0000-0000-000000000002';
  delete from public.blog_posts where id = 'dddddddd-0000-0000-0000-000000000003';
end $$;
select pg_temp.pass('admins write, publish and delete posts');
select pg_temp.expect_error($q$insert into public.blog_posts (slug, title, author, status) values ('no-date', 'Published without a date', 'Visita', 'published')$q$, 'a published post needs a publish date');
select pg_temp.expect_error($q$insert into public.blog_posts (slug, title, author) values ('Bad Slug!', 'A post with a bad slug', 'Visita')$q$, 'slugs are lowercase words and dashes');
reset role;

do $$ begin
  assert (select kind from public.venue_events limit 1) is not null or not exists (select 1 from public.venue_events), 'events have a kind';
end $$;
select pg_temp.expect_error($q$update public.venue_events set kind = 'party'$q$, 'event kinds are music, promo, contest or community');
select pg_temp.pass('events get a kind, community by default');

-- ---------- owner invites (2026-12-08) ----------
insert into auth.users (id, email, aud, role, email_confirmed_at) values
  ('eeeeeeee-0000-0000-0000-000000000001', 'Multi.Owner@Example.com', 'authenticated', 'authenticated', now()),
  ('eeeeeeee-0000-0000-0000-000000000002', 'unverified@example.com', 'authenticated', 'authenticated', null);
insert into public.venues (id, slug, name, is_published) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'invite-cafe-one', 'Invite One', true),
  ('aaaaaaaa-0000-0000-0000-0000000000e2', 'invite-cafe-two', 'Invite Two', false);

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
insert into public.venue_owner_invites (venue_id, email, contact_phone) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'multi.owner@example.com', '09171234567'),
  ('aaaaaaaa-0000-0000-0000-0000000000e2', 'multi.owner@example.com', null),
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'unverified@example.com', null);
select pg_temp.pass('admins invite owners by email, with or without a phone');
select pg_temp.expect_error($q$insert into public.venue_owner_invites (venue_id, email) values ('aaaaaaaa-0000-0000-0000-0000000000e1', 'Not Lower@Example.com')$q$, 'invite emails are stored lowercase and well-formed');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  assert (select count(*) from public.venue_owner_invites) = 0, 'visitors see no invites';
  assert public.claim_owner_invites() = 0, 'someone with no invite gets nothing';
end $$;
select pg_temp.expect_error($q$insert into public.venue_owner_invites (venue_id, email) values ('aaaaaaaa-0000-0000-0000-0000000000e1', 'me@example.com')$q$, 'visitors cannot invite owners');
select pg_temp.expect_error($q$select public.admin_remove_venue_owner(gen_random_uuid())$q$, 'visitors cannot remove owners');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000002","role":"authenticated"}';
do $$ begin assert public.claim_owner_invites() = 0, 'an unverified email claims nothing'; end $$;
select pg_temp.pass('an unverified email does not pick up an invite');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin
  assert public.claim_owner_invites() = 2, 'both cafes are added';
  assert public.is_venue_owner('aaaaaaaa-0000-0000-0000-0000000000e1') and public.is_venue_owner('aaaaaaaa-0000-0000-0000-0000000000e2');
  assert public.claim_owner_invites() = 0, 'claiming again adds nothing';
  assert (select contact_phone from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-0000000000e1' and profile_id = 'eeeeeeee-0000-0000-0000-000000000001') = '09171234567';
end $$;
select pg_temp.pass('signing in with an invited email (any case) makes you owner of every invited cafe, once');
reset role;

do $$ begin
  assert (select count(*) from public.venue_owner_invites where email = 'multi.owner@example.com' and claimed_by = 'eeeeeeee-0000-0000-0000-000000000001') = 2;
end $$;
select pg_temp.pass('used invites record who claimed them');
select pg_temp.expect_error($q$insert into public.venue_owners (venue_id, profile_id, role_title, contact_phone) values ('aaaaaaaa-0000-0000-0000-0000000000e1', '11111111-1111-1111-1111-111111111111', 'Owner', null)$q$, 'a claim without a phone is still refused');

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$
declare oid uuid;
begin
  select id into oid from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-0000000000e2' and profile_id = 'eeeeeeee-0000-0000-0000-000000000001';
  perform public.admin_remove_venue_owner(oid);
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.venue_owners where venue_id = 'aaaaaaaa-0000-0000-0000-0000000000e2' and profile_id = 'eeeeeeee-0000-0000-0000-000000000001');
end $$;
select pg_temp.pass('admins remove an owner from a cafe');

-- ---------- other cafes from OpenStreetMap (2026-12-08) ----------
insert into public.osm_cafes (osm_ref, name, lat, lng, hidden) values
  ('node/9000000001', 'Smoke Visible Cafe', 8.48, 124.64, false),
  ('node/9000000002', 'Smoke Hidden Cafe', 8.49, 124.65, true);

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  assert (select count(*) from public.osm_cafes where osm_ref like 'node/900000000%') = 1, 'anon sees hidden cafes';
  assert (select name from public.osm_cafes where osm_ref = 'node/9000000001') = 'Smoke Visible Cafe';
end $$;
select pg_temp.pass('signed-out visitors read other cafes that are not hidden');
select pg_temp.expect_error($q$insert into public.osm_cafes (osm_ref, name, lat, lng) values ('node/1', 'Anon cafe', 8.4, 124.6)$q$, 'signed-out visitors cannot add other cafes');
select pg_temp.expect_error($q$select public.admin_refresh_osm_cafes('[]'::jsonb)$q$, 'signed-out visitors cannot refresh other cafes');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$ begin
  assert (select count(*) from public.osm_cafes where osm_ref like 'node/900000000%') = 1, 'visitors see hidden cafes';
  update public.osm_cafes set hidden = true where osm_ref = 'node/9000000001';
  update public.osm_cafes set hidden = false where osm_ref = 'node/9000000002';
  delete from public.osm_cafes where osm_ref = 'node/9000000001';
end $$;
reset role;
do $$ begin
  assert (select hidden from public.osm_cafes where osm_ref = 'node/9000000001') = false, 'a visitor hid a cafe';
  assert (select hidden from public.osm_cafes where osm_ref = 'node/9000000002') = true, 'a visitor unhid a cafe';
end $$;
select pg_temp.pass('visitors cannot hide, unhide or delete other cafes');
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select pg_temp.expect_error($q$insert into public.osm_cafes (osm_ref, name, lat, lng) values ('node/2', 'Visitor cafe', 8.4, 124.6)$q$, 'visitors cannot add other cafes');
select pg_temp.expect_error($q$select public.admin_refresh_osm_cafes('[]'::jsonb)$q$, 'visitors cannot refresh other cafes');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$ begin
  assert (select count(*) from public.osm_cafes where osm_ref like 'node/900000000%') = 2, 'admins see hidden cafes too';
  update public.osm_cafes set hidden = true where osm_ref = 'node/9000000001';
  update public.osm_cafes set hidden = false where osm_ref = 'node/9000000002';
  assert (select hidden from public.osm_cafes where osm_ref = 'node/9000000001');
  assert not (select hidden from public.osm_cafes where osm_ref = 'node/9000000002');
end $$;
select pg_temp.pass('admins hide and unhide other cafes');
do $$
declare r jsonb;
begin
  -- 9000000001 is hidden and missing from the list: kept. 9000000002 is missing: removed.
  r := public.admin_refresh_osm_cafes('[
    {"osm_ref":"node/9000000003","name":"Smoke New Cafe","lat":8.47,"lng":124.63,"opening_hours":"Mo-Su 08:00-22:00","kind":"coffee_shop"},
    {"osm_ref":"node/9000000003","name":"Smoke New Cafe","lat":8.47,"lng":124.63}
  ]'::jsonb);
  assert (r ->> 'added')::int = 1 and (r ->> 'removed')::int >= 1, r::text;
  assert exists (select 1 from public.osm_cafes where osm_ref = 'node/9000000001' and hidden), 'a hidden cafe survives a refresh';
  assert not exists (select 1 from public.osm_cafes where osm_ref = 'node/9000000002'), 'a cafe gone from the list is removed';
  r := public.admin_refresh_osm_cafes('[{"osm_ref":"node/9000000001","name":"Smoke Renamed","lat":8.48,"lng":124.64}]'::jsonb);
  assert (r ->> 'updated')::int = 1, r::text;
  assert (select hidden and name = 'Smoke Renamed' from public.osm_cafes where osm_ref = 'node/9000000001'), 'a refresh keeps the hide';
end $$;
select pg_temp.pass('admins refresh the list: new cafes added, missing ones removed, hides kept');
select pg_temp.expect_error($q$insert into public.osm_cafes (osm_ref, name, lat, lng) values ('osm 1', 'Bad ref', 8.4, 124.6)$q$, 'other cafe refs look like node/<id>');
select pg_temp.expect_error($q$select public.admin_refresh_osm_cafes('{}'::jsonb)$q$, 'a refresh needs a list');
reset role;

rollback;
\echo ALL RLS SMOKE TESTS PASSED
