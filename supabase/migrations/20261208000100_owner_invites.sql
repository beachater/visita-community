-- Owner invites (approved 2026-12-08): when admins add a cafe, they can add
-- the owner's Google email. The first time that person signs in to the owner
-- portal, the cafe is theirs: no claim form, no proof, no waiting. The same
-- email on several cafes gives them all of them. Invites don't expire; admins
-- remove them instead.
--
-- Google has verified the email, so signing in with it is the proof. Matching
-- is case-insensitive.

create table public.venue_owner_invites (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references public.venues (id) on delete cascade,
  email         text not null check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  role_title    text not null default 'Owner' check (char_length(trim(role_title)) between 1 and 80),
  contact_phone text check (contact_phone ~ '^\+?[0-9(][0-9 ()-]{6,19}$'),
  invited_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  -- Filled in when the invite turns into an ownership.
  claimed_by    uuid references public.profiles (id) on delete set null,
  claimed_at    timestamptz,

  -- claimed_by can go null later (account deleted); claimed_at stays.
  constraint venue_owner_invites_claimed check (claimed_by is null or claimed_at is not null)
);

-- One open invite per email per cafe.
create unique index venue_owner_invites_open_idx on public.venue_owner_invites (venue_id, email) where claimed_at is null;
create index venue_owner_invites_email_idx on public.venue_owner_invites (email) where claimed_at is null;

alter table public.venue_owner_invites enable row level security;

create policy "admins manage owner invites"
  on public.venue_owner_invites for all
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select, insert, delete on public.venue_owner_invites to authenticated;

-- Invited owners may not have given a phone number; people filing a claim
-- still must (the claim form asks, and this keeps it so).
alter table public.venue_owners alter column contact_phone drop not null;
alter table public.venue_owners
  add constraint venue_owners_claim_has_phone check (contact_phone is not null or status = 'approved');

-- Turns the signed-in person's open invites into approved ownership. Called
-- by the owner portal each time it loads someone's access, so it covers new
-- and existing accounts. Returns how many cafes were added.
create or replace function public.claim_owner_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_email text;
  inv record;
  added integer := 0;
begin
  if me is null then
    return 0;
  end if;
  select lower(u.email) into my_email
  from auth.users u
  where u.id = me and u.email_confirmed_at is not null;
  if my_email is null then
    return 0;
  end if;

  for inv in
    select * from public.venue_owner_invites
    where email = my_email and claimed_at is null
    for update skip locked
  loop
    -- A pending claim for the same cafe is approved; an approved one stays.
    update public.venue_owners
      set status = 'approved',
          review_note = 'Invited by a Visita admin',
          reviewed_by = inv.invited_by,
          reviewed_at = now(),
          contact_phone = coalesce(contact_phone, inv.contact_phone)
      where venue_id = inv.venue_id and profile_id = me and status = 'pending';
    if not found and not exists (
      select 1 from public.venue_owners where venue_id = inv.venue_id and profile_id = me and status = 'approved'
    ) then
      insert into public.venue_owners (venue_id, profile_id, status, role_title, contact_phone, review_note, reviewed_by, reviewed_at)
      values (inv.venue_id, me, 'approved', inv.role_title, inv.contact_phone, 'Invited by a Visita admin', inv.invited_by, now());
      added := added + 1;
    end if;
    update public.venue_owner_invites set claimed_by = me, claimed_at = now() where id = inv.id;
  end loop;
  return added;
end;
$$;

revoke execute on function public.claim_owner_invites() from public, anon;
grant execute on function public.claim_owner_invites() to authenticated;

-- Admins remove an owner from a cafe (a typo in an invite, staff changes).
create or replace function public.admin_remove_venue_owner(p_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'only admins can remove owners' using errcode = '42501';
  end if;
  delete from public.venue_owners where id = p_owner_id;
end;
$$;

revoke execute on function public.admin_remove_venue_owner(uuid) from public, anon;
grant execute on function public.admin_remove_venue_owner(uuid) to authenticated;
