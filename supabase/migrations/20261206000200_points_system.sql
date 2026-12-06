-- Points system, part 2 (approved 2026-12-06, canvas "Pts*" boards). Visitors
-- earn points for helping; admins tune what each action earns during beta;
-- partner cafes can offer beta-test vouchers for points.
--
-- Everything is off until an admin turns it on (platform_settings.points_enabled,
-- vouchers_enabled). Awards happen in the database, in triggers on the rows
-- that earn them, so no client can mint points.
--
-- Review points belong to the cafe, not the review (decided 2026-12-06): one
-- review's worth per person per cafe, ever. Deleting or hiding the review takes
-- them back with a 'revoked' row; posting again at that cafe earns nothing,
-- because the ledger's unique (user, reason, source) index is keyed on the cafe.

-- ---------------------------------------------------------------------------
-- Switches and per-action settings.

alter table public.platform_settings
  add column points_enabled boolean not null default false,
  add column vouchers_enabled boolean not null default false;

grant update (points_enabled, vouchers_enabled) on public.platform_settings to authenticated;

create table public.point_rules (
  reason      public.point_reason primary key,
  points      integer not null check (points between 0 and 1000),
  -- Most a person can earn this way per day (Manila); null is no limit.
  daily_limit integer check (daily_limit > 0),
  enabled     boolean not null default true,
  updated_at  timestamptz not null default now(),
  constraint point_rules_earning_reasons check (reason in (
    'review', 'review_photo', 'first_review', 'amenity_confirm', 'outdated_report',
    'check_in', 'streak', 'referral', 'referral_milestone'
  ))
);

-- Suggested starting values (approved 2026-12-06). Check-ins and streaks stay
-- off until check-in is built; referrals until the invite flow is.
insert into public.point_rules (reason, points, daily_limit, enabled) values
  ('review', 20, null, true),
  ('review_photo', 10, null, true),
  ('first_review', 30, null, true),
  ('outdated_report', 10, 5, true),
  ('amenity_confirm', 2, 5, true),
  ('referral', 50, 3, false),
  ('check_in', 10, 3, false);

create trigger point_rules_set_updated_at
  before update on public.point_rules
  for each row execute function public.set_updated_at();

alter table public.point_rules enable row level security;

create policy "anyone reads point rules" on public.point_rules
  for select to anon, authenticated using (true);
create policy "admins change point rules" on public.point_rules
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.point_rules from anon, authenticated;
grant select on public.point_rules to anon, authenticated;
grant update (points, daily_limit, enabled) on public.point_rules to authenticated;

-- ---------------------------------------------------------------------------
-- Ledger additions: a take-back points at the award it reverses (once), and
-- admin adjustments can carry a short note.

alter table public.point_events
  add column reverses bigint unique references public.point_events (id) on delete cascade,
  add column note text check (char_length(note) <= 200),
  add constraint point_events_revoked_reverses check ((reason = 'revoked') = (reverses is not null));

-- Start of today in Manila, for daily limits.
create function public.manila_day_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
$$;

-- Give `p_user` the points `p_reason` is worth for `p_source`, if points are on,
-- the action is on, today's limit isn't reached and it wasn't already given.
-- Returns the points given (0 when nothing was). Internal: triggers only.
create function public.award_points(p_user uuid, p_reason public.point_reason, p_source uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  rule public.point_rules%rowtype;
  used integer;
  added integer;
begin
  if not coalesce((select s.points_enabled from public.platform_settings s), false) then
    return 0;
  end if;
  select * into rule from public.point_rules r where r.reason = p_reason;
  if not found or not rule.enabled or rule.points = 0 then
    return 0;
  end if;
  if rule.daily_limit is not null then
    select count(*) into used from public.point_events e
     where e.user_id = p_user and e.reason = p_reason and e.created_at >= public.manila_day_start();
    if used >= rule.daily_limit then
      return 0;
    end if;
  end if;
  insert into public.point_events (user_id, amount, reason, source_id)
  values (p_user, rule.points, p_reason, p_source)
  on conflict (user_id, reason, source_id) where source_id is not null do nothing;
  get diagnostics added = row_count;
  if added = 0 then
    return 0;
  end if;
  perform public.refresh_badges(p_user);
  return rule.points;
end;
$$;

-- Take back every standing award of `p_reasons` for `p_source`. Always runs,
-- even with points off, so switching points off can't keep farmed points.
create function public.revoke_points(p_user uuid, p_source uuid, p_reasons public.point_reason[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  taken integer;
begin
  insert into public.point_events (user_id, amount, reason, reverses)
  select e.user_id, -e.amount, 'revoked', e.id
    from public.point_events e
   where e.user_id = p_user and e.source_id = p_source and e.reason = any (p_reasons) and e.amount > 0
     and not exists (select 1 from public.point_events r where r.reverses = e.id)
  on conflict (reverses) do nothing;
  get diagnostics taken = row_count;
  return taken;
end;
$$;

-- ---------------------------------------------------------------------------
-- Badges: the ones points can already earn. Earned badges stay earned.

insert into public.badges (id, name, description, category, threshold) values
  ('first_review', 'First review', 'Wrote your first review', 'reviews', 1),
  ('explorer', 'Explorer', 'Reviewed 5 different cafes', 'reviews', 5),
  ('photographer', 'Photographer', 'Added 10 review photos', 'reviews', 10),
  ('fact_checker', 'Fact checker', 'Confirmed 25 cafe details', 'accuracy', 25),
  ('founding_member', 'Founding member', 'Joined in Visita''s first months', 'community', null)
on conflict (id) do update
  set name = excluded.name, description = excluded.description, category = excluded.category, threshold = excluded.threshold;

create function public.refresh_badges(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  reviewed integer;
  photos integer;
  confirms integer;
begin
  select count(distinct r.venue_id), count(*) filter (where r.photo_url is not null)
    into reviewed, photos
    from public.reviews r where r.author_id = p_user and r.status = 'visible';
  select count(*) into confirms from public.amenity_reports a where a.profile_id = p_user and a.verdict = 'confirm';

  insert into public.user_badges (user_id, badge_id)
  select p_user, b.id
    from public.badges b
   where (b.id = 'first_review' and reviewed >= 1)
      or (b.id = 'explorer' and reviewed >= coalesce(b.threshold, 5))
      or (b.id = 'photographer' and photos >= coalesce(b.threshold, 10))
      or (b.id = 'fact_checker' and confirms >= coalesce(b.threshold, 25))
      -- Founding members: joined before 1 April 2027 (launch is 29 Dec 2026).
      or (b.id = 'founding_member' and exists (
            select 1 from public.profiles p where p.id = p_user and p.created_at < '2027-04-01 00:00+08'))
  on conflict do nothing;
end;
$$;

-- The You page asks for this so badges like Founding member show before any
-- points are earned. Only while points are on.
create function public.refresh_my_badges()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and coalesce((select s.points_enabled from public.platform_settings s), false) then
    perform public.refresh_badges(auth.uid());
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Earning: reviews.

create function public.reviews_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  review_reasons constant public.point_reason[] := array['review', 'review_photo', 'first_review']::public.point_reason[];
begin
  if tg_op = 'INSERT' then
    if new.status = 'visible' and public.award_points(new.author_id, 'review', new.venue_id) > 0 then
      -- First review of the cafe ever: nobody else has reviewed it, and the
      -- bonus was never given for it before.
      if not exists (select 1 from public.reviews r where r.venue_id = new.venue_id and r.id <> new.id)
         and not exists (select 1 from public.point_events e where e.reason = 'first_review' and e.source_id = new.venue_id) then
        perform public.award_points(new.author_id, 'first_review', new.venue_id);
      end if;
      if new.photo_url is not null then
        perform public.award_points(new.author_id, 'review_photo', new.venue_id);
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'visible' and new.status = 'hidden' then
      perform public.revoke_points(new.author_id, new.venue_id, review_reasons);
    elsif new.status = 'visible' and old.photo_url is null and new.photo_url is not null
      -- A photo added later earns only while the review's own award stands.
      and exists (
        select 1 from public.point_events e
         where e.user_id = new.author_id and e.reason = 'review' and e.source_id = new.venue_id
           and not exists (select 1 from public.point_events r where r.reverses = e.id)
      ) then
      perform public.award_points(new.author_id, 'review_photo', new.venue_id);
    end if;
    return new;
  end if;

  -- DELETE. Skipped when the whole account is being deleted (the profile is
  -- already gone and its points go with it).
  if exists (select 1 from public.profiles p where p.id = old.author_id) then
    perform public.revoke_points(old.author_id, old.venue_id, review_reasons);
  end if;
  return old;
end;
$$;

create trigger reviews_points
  after insert or update of status, photo_url or delete on public.reviews
  for each row execute function public.reviews_points();

-- ---------------------------------------------------------------------------
-- Earning: confirming an amenity, and a "this changed" report an admin
-- confirms (resolved, not dismissed).

create function public.amenity_reports_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.verdict = 'confirm' then
    perform public.award_points(new.profile_id, 'amenity_confirm', new.id);
  elsif tg_op = 'UPDATE' and new.verdict = 'dispute' and new.status = 'resolved' and old.status <> 'resolved' then
    perform public.award_points(new.profile_id, 'outdated_report', new.id);
  end if;
  return new;
end;
$$;

create trigger amenity_reports_points
  after insert or update of status on public.amenity_reports
  for each row execute function public.amenity_reports_points();

-- ---------------------------------------------------------------------------
-- Beta-test vouchers: an admin adds a reward for a partner cafe; a visitor
-- spends points for a code that lasts 15 minutes; the cafe checks the code,
-- which marks it used. Unused codes give the points back.

create table public.vouchers (
  id         uuid primary key default gen_random_uuid(),
  venue_id   uuid not null references public.venues (id) on delete cascade,
  title      text not null check (char_length(title) between 2 and 80),
  cost       integer not null check (cost between 1 and 100000),
  stock      integer not null check (stock between 1 and 100000),
  active     boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index vouchers_venue_idx on public.vouchers (venue_id);

create table public.voucher_redemptions (
  id         uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.vouchers (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z2-9]{3}-[A-Z2-9]{3}$'),
  -- The cost when redeemed, so a later price change doesn't change refunds.
  points     integer not null check (points > 0),
  expires_at timestamptz not null,
  used_at    timestamptz,
  used_by    uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index voucher_redemptions_voucher_idx on public.voucher_redemptions (voucher_id);
create index voucher_redemptions_user_idx on public.voucher_redemptions (user_id, created_at desc);

alter table public.vouchers enable row level security;
alter table public.voucher_redemptions enable row level security;

create policy "anyone reads active vouchers" on public.vouchers
  for select to anon, authenticated using (active);
create policy "admins manage vouchers" on public.vouchers
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "visitors read their redemptions" on public.voucher_redemptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "admins read redemptions" on public.voucher_redemptions
  for select to authenticated using ((select public.is_admin()));

revoke all on public.vouchers from anon, authenticated;
revoke all on public.voucher_redemptions from anon, authenticated;
grant select on public.vouchers to anon, authenticated;
grant insert (venue_id, title, cost, stock, active) on public.vouchers to authenticated;
grant update (title, cost, stock, active) on public.vouchers to authenticated;
grant select on public.voucher_redemptions to authenticated;

-- How many of a voucher are taken: used, or a code still running.
create function public.voucher_taken(p_voucher uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.voucher_redemptions r
   where r.voucher_id = p_voucher and (r.used_at is not null or r.expires_at > now());
$$;

grant execute on function public.voucher_taken(uuid) to anon, authenticated;

-- Points back for codes that ran out unused (all of them, or one person's).
create function public.settle_voucher_refunds(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.point_events (user_id, amount, reason, source_id)
  select r.user_id, r.points, 'voucher_refund', r.id
    from public.voucher_redemptions r
   where r.used_at is null and r.expires_at <= now() and (p_user is null or r.user_id = p_user)
  on conflict (user_id, reason, source_id) where source_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create function public.settle_my_vouchers()
returns integer
language sql
security definer
set search_path = ''
as $$
  select case when auth.uid() is null then 0 else public.settle_voucher_refunds(auth.uid()) end;
$$;

-- A readable code like K7Q-42M: no 0/O or 1/I.
create function public.new_voucher_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := uuid_send(gen_random_uuid());
  c text := '';
begin
  for i in 0..5 loop
    c := c || substr(abc, (get_byte(bytes, i) % 32) + 1, 1);
    if i = 2 then c := c || '-'; end if;
  end loop;
  return c;
end;
$$;

-- Spend points on a voucher. Returns the code (the running one, if this person
-- already has one for this voucher) and the new balance.
create function public.redeem_voucher(p_voucher uuid)
returns table (redemption_id uuid, code text, expires_at timestamptz, balance integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v public.vouchers%rowtype;
  bal integer;
  rid uuid;
  c text;
  tries integer := 0;
begin
  if uid is null then
    raise exception 'Sign in to redeem rewards.' using errcode = '42501';
  end if;
  if not coalesce((select s.points_enabled and s.vouchers_enabled from public.platform_settings s), false) then
    raise exception 'Rewards aren''t available right now.' using errcode = 'P0001';
  end if;
  -- One redemption at a time per person, so the balance check holds.
  perform pg_advisory_xact_lock(hashtext('points:' || uid::text));
  perform public.settle_voucher_refunds(uid);

  select * into v from public.vouchers where id = p_voucher for update;
  if not found or not v.active then
    raise exception 'This reward isn''t available anymore.' using errcode = 'P0001';
  end if;

  select coalesce(sum(e.amount), 0)::integer into bal from public.point_events e where e.user_id = uid;

  return query
    select r.id, r.code, r.expires_at, bal from public.voucher_redemptions r
     where r.voucher_id = v.id and r.user_id = uid and r.used_at is null and r.expires_at > now()
     limit 1;
  if found then
    return;
  end if;

  if public.voucher_taken(v.id) >= v.stock then
    raise exception 'All of these have been claimed.' using errcode = 'P0001';
  end if;
  if bal < v.cost then
    raise exception 'Not enough points yet.' using errcode = 'P0001';
  end if;

  loop
    c := public.new_voucher_code();
    begin
      insert into public.voucher_redemptions (voucher_id, user_id, code, points, expires_at)
      values (v.id, uid, c, v.cost, now() + interval '15 minutes')
      returning id into rid;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 5 then raise; end if;
    end;
  end loop;

  insert into public.point_events (user_id, amount, reason, source_id)
  values (uid, -v.cost, 'voucher_redeem', rid);

  return query select rid, c, now() + interval '15 minutes', bal - v.cost;
end;
$$;

-- The cafe checks a code: valid ones are marked used. Owners of the cafe and
-- admins only. status: ok | used | expired | not_found.
create function public.use_voucher_code(p_venue uuid, p_code text)
returns table (status text, title text, visitor text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  r record;
begin
  if not (public.is_venue_owner(p_venue) or public.is_admin()) then
    raise exception 'Only this cafe can check its codes.' using errcode = '42501';
  end if;
  if char_length(norm) <> 6 then
    return query select 'not_found'::text, null::text, null::text;
    return;
  end if;

  select x.id, x.user_id, x.used_at, x.expires_at, v.title, p.display_name
    into r
    from public.voucher_redemptions x
    join public.vouchers v on v.id = x.voucher_id
    left join public.profiles p on p.id = x.user_id
   where x.code = substr(norm, 1, 3) || '-' || substr(norm, 4, 3) and v.venue_id = p_venue
   for update of x;

  if not found then
    return query select 'not_found'::text, null::text, null::text;
  elsif r.used_at is not null then
    return query select 'used'::text, r.title, null::text;
  elsif r.expires_at <= now() then
    perform public.settle_voucher_refunds(r.user_id);
    return query select 'expired'::text, r.title, null::text;
  else
    update public.voucher_redemptions set used_at = now(), used_by = auth.uid() where id = r.id;
    return query select 'ok'::text, r.title,
      nullif(trim(split_part(coalesce(r.display_name, ''), ' ', 1) || ' ' || left(split_part(coalesce(r.display_name, ''), ' ', 2), 1) || case when split_part(coalesce(r.display_name, ''), ' ', 2) <> '' then '.' else '' end), '');
  end if;
end;
$$;

-- A cafe's vouchers with how many are used and left.
create function public.venue_voucher_stats(p_venue uuid)
returns table (id uuid, title text, cost integer, stock integer, used integer, available integer, active boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_venue_owner(p_venue) or public.is_admin()) then
    raise exception 'Only this cafe can see its rewards.' using errcode = '42501';
  end if;
  return query
    select v.id, v.title, v.cost, v.stock,
           (select count(*)::integer from public.voucher_redemptions r where r.voucher_id = v.id and r.used_at is not null),
           greatest(0, v.stock - public.voucher_taken(v.id)),
           v.active
      from public.vouchers v
     where v.venue_id = p_venue
     order by v.created_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin tools.

create function public.admin_points_week()
returns table (points integer, visitors integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select coalesce(sum(e.amount), 0)::integer, count(distinct e.user_id)::integer
      from public.point_events e
     where e.created_at >= now() - interval '7 days' and e.amount > 0
       and e.reason not in ('voucher_refund', 'admin_adjustment')
       -- Earned and kept: awards taken back since don't count.
       and not exists (select 1 from public.point_events r where r.reverses = e.id);
end;
$$;

create function public.admin_find_visitors(p_query text)
returns table (id uuid, name text, email text, balance integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  q text := '%' || replace(replace(replace(trim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_query, ''))) < 2 then
    return;
  end if;
  return query
    select p.id, p.display_name, u.email::text,
           coalesce((select sum(e.amount) from public.point_events e where e.user_id = p.id), 0)::integer
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.display_name ilike q or u.email ilike q
     order by p.display_name nulls last
     limit 10;
end;
$$;

create function public.admin_adjust_points(p_user uuid, p_amount integer, p_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_amount = 0 or abs(p_amount) > 10000 then
    raise exception 'Use a whole number between -10000 and 10000, not 0.' using errcode = '22023';
  end if;
  insert into public.point_events (user_id, amount, reason, note)
  values (p_user, p_amount, 'admin_adjustment', nullif(left(trim(coalesce(p_note, '')), 200), ''));
  return (select coalesce(sum(e.amount), 0)::integer from public.point_events e where e.user_id = p_user);
end;
$$;

-- All vouchers with their cafe and counts, for the admin Vouchers page.
create function public.admin_vouchers()
returns table (id uuid, venue_id uuid, venue_name text, title text, cost integer, stock integer, used integer, available integer, active boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select v.id, v.venue_id, ve.name, v.title, v.cost, v.stock,
           (select count(*)::integer from public.voucher_redemptions r where r.voucher_id = v.id and r.used_at is not null),
           greatest(0, v.stock - public.voucher_taken(v.id)),
           v.active
      from public.vouchers v
      join public.venues ve on ve.id = v.venue_id
     order by v.created_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what. Internal helpers: nobody but the database itself.

revoke execute on function public.award_points(uuid, public.point_reason, uuid) from public, anon, authenticated;
revoke execute on function public.revoke_points(uuid, uuid, public.point_reason[]) from public, anon, authenticated;
revoke execute on function public.refresh_badges(uuid) from public, anon, authenticated;
revoke execute on function public.settle_voucher_refunds(uuid) from public, anon, authenticated;
revoke execute on function public.new_voucher_code() from public, anon, authenticated;
revoke execute on function public.reviews_points() from public, anon, authenticated;
revoke execute on function public.amenity_reports_points() from public, anon, authenticated;

revoke execute on function public.refresh_my_badges() from public, anon;
revoke execute on function public.settle_my_vouchers() from public, anon;
revoke execute on function public.redeem_voucher(uuid) from public, anon;
revoke execute on function public.use_voucher_code(uuid, text) from public, anon;
revoke execute on function public.venue_voucher_stats(uuid) from public, anon;
revoke execute on function public.admin_points_week() from public, anon;
revoke execute on function public.admin_find_visitors(text) from public, anon;
revoke execute on function public.admin_adjust_points(uuid, integer, text) from public, anon;
revoke execute on function public.admin_vouchers() from public, anon;
grant execute on function public.refresh_my_badges() to authenticated;
grant execute on function public.settle_my_vouchers() to authenticated;
grant execute on function public.redeem_voucher(uuid) to authenticated;
grant execute on function public.use_voucher_code(uuid, text) to authenticated;
grant execute on function public.venue_voucher_stats(uuid) to authenticated;
grant execute on function public.admin_points_week() to authenticated;
grant execute on function public.admin_find_visitors(text) to authenticated;
grant execute on function public.admin_adjust_points(uuid, integer, text) to authenticated;
grant execute on function public.admin_vouchers() to authenticated;
