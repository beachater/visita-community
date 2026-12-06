-- Monthly summary for cafe owners (approved 2026-12-06): one month of a
-- cafe's numbers next to the month before, plus what the highlight rules
-- need. In-app only for the beta (no email).
--
-- Owners of the venue and admins only. Everything is an aggregate (RA 10173):
-- no event, session, review author or saver leaves the database. Analytics
-- only counts visitors who allowed usage stats. Months are Manila months.

create or replace function public.venue_monthly_summary(p_venue_id uuid, p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m_start date;
  this_from timestamptz;
  this_to timestamptz;
  last_from timestamptz;
  last_to timestamptz;
  partial_through date;
  views int;
  first_day date;
begin
  if not (public.is_venue_owner(p_venue_id) or public.is_admin()) then
    raise exception 'only this venue''s owners can see its summary' using errcode = '42501';
  end if;
  if p_month is null then
    raise exception 'pick a month' using errcode = '22023';
  end if;

  m_start := date_trunc('month', p_month)::date;
  -- Midnight on the 1st, Manila time.
  this_from := m_start::timestamp at time zone 'Asia/Manila';
  this_to := (m_start + interval '1 month')::timestamp at time zone 'Asia/Manila';
  last_from := (m_start - interval '1 month')::timestamp at time zone 'Asia/Manila';
  last_to := this_from;
  -- The month in progress is compared with the same stretch of last month
  -- (Dec 1-6 against Nov 1-6), not all of it, so it doesn't read as a drop.
  if this_to > now() and this_from <= now() then
    last_to := least(this_from, last_from + (now() - this_from));
    partial_through := (now() at time zone 'Asia/Manila')::date;
  end if;

  select count(*) into views
  from public.analytics_events
  where venue_id = p_venue_id and type = 'profile_view' and occurred_at >= this_from and occurred_at < this_to;

  -- The month picker goes back to the venue's first recorded event.
  select least(
    (select min((occurred_at at time zone 'Asia/Manila')::date) from public.analytics_events where venue_id = p_venue_id),
    (select min(day) from public.analytics_daily where venue_id = p_venue_id)
  ) into first_day;

  return jsonb_build_object(
    'month', m_start,
    'partial_through', partial_through,
    'first_month', date_trunc('month', first_day)::date,
    'this', public.venue_month_numbers(p_venue_id, this_from, this_to),
    'last', public.venue_month_numbers(p_venue_id, last_from, last_to),
    -- Overall rating (visible reviews) at the end of each month.
    'rating_now', (
      select jsonb_build_object('average', round(avg(rating), 2), 'count', count(*))
      from public.reviews where venue_id = p_venue_id and status = 'visible' and created_at < this_to
    ),
    'rating_before', (
      select jsonb_build_object('average', round(avg(rating), 2), 'count', count(*))
      from public.reviews where venue_id = p_venue_id and status = 'visible' and created_at < this_from
    ),
    -- Busiest weekday and time of day for profile views: a broad block, not
    -- an hour, and only with at least 5 views in the month.
    'busiest', case when views >= 5 then (
      select jsonb_build_object('dow', dow, 'block', block, 'count', n)
      from (
        select extract(isodow from t)::int as dow,
               case when extract(hour from t) between 5 and 11 then 'morning'
                    when extract(hour from t) between 12 and 16 then 'afternoon'
                    when extract(hour from t) between 17 and 21 then 'evening'
                    else 'night' end as block,
               count(*) as n
        from (
          select occurred_at at time zone 'Asia/Manila' as t
          from public.analytics_events
          where venue_id = p_venue_id and type = 'profile_view' and occurred_at >= this_from and occurred_at < this_to
        ) e
        group by 1, 2
        order by n desc, dow, block
        limit 1
      ) b
    ) end,
    -- Filters that were on when someone opened the cafe this month.
    'filters', coalesce((
      select jsonb_agg(jsonb_build_object('filter', f, 'count', n) order by n desc, f)
      from (
        select f, count(*) as n
        from public.analytics_events e, jsonb_array_elements_text(coalesce(e.props -> 'filters', '[]'::jsonb)) f
        where e.venue_id = p_venue_id and e.type = 'profile_view' and e.occurred_at >= this_from and e.occurred_at < this_to
        group by f
        order by n desc, f
        limit 3
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- The counted numbers for one period. Internal: called only by
-- venue_monthly_summary, which checks who is asking.
create or replace function public.venue_month_numbers(p_venue_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ev as (
    select type::text as type, count(*)::int as n
    from public.analytics_events
    where venue_id = p_venue_id and occurred_at >= p_from and occurred_at < p_to
    group by type
    union all
    -- Events older than 24 months survive only as daily totals.
    select type::text, sum(count)::int
    from public.analytics_daily
    where venue_id = p_venue_id
      and day >= (p_from at time zone 'Asia/Manila')::date and day < (p_to at time zone 'Asia/Manila')::date
    group by type
  ), totals as (
    select type, sum(n)::int as n from ev group by type
  )
  select jsonb_build_object(
    'profile_view', coalesce((select n from totals where type = 'profile_view'), 0),
    'walkthrough_open', coalesce((select n from totals where type = 'walkthrough_open'), 0),
    'directions_tap', coalesce((select n from totals where type = 'directions_tap'), 0),
    'search_appearance', coalesce((select n from totals where type = 'search_appearance'), 0),
    'reviews', (select count(*) from public.reviews r
                where r.venue_id = p_venue_id and r.status = 'visible' and r.created_at >= p_from and r.created_at < p_to),
    'review_average', (select round(avg(r.rating), 2) from public.reviews r
                       where r.venue_id = p_venue_id and r.status = 'visible' and r.created_at >= p_from and r.created_at < p_to),
    'saves', (select count(*) from public.saved_venues s
              where s.venue_id = p_venue_id and s.created_at >= p_from and s.created_at < p_to),
    'amenity_confirms', (select count(*) from public.amenity_reports a
                         where a.venue_id = p_venue_id and a.verdict = 'confirm' and a.status <> 'dismissed'
                           and a.created_at >= p_from and a.created_at < p_to),
    'amenity_disputes', (select count(*) from public.amenity_reports a
                         where a.venue_id = p_venue_id and a.verdict = 'dispute' and a.status <> 'dismissed'
                           and a.created_at >= p_from and a.created_at < p_to),
    'vouchers_used', (select count(*) from public.voucher_redemptions r
                      join public.vouchers v on v.id = r.voucher_id
                      where v.venue_id = p_venue_id and r.used_at >= p_from and r.used_at < p_to)
  );
$$;

revoke execute on function public.venue_month_numbers(uuid, timestamptz, timestamptz) from public, anon, authenticated;

revoke execute on function public.venue_monthly_summary(uuid, date) from public, anon;
grant execute on function public.venue_monthly_summary(uuid, date) to authenticated;
