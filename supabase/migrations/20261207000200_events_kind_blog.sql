-- Events in Cagayan de Oro and the Visita blog (approved 2026-12-06, boards
-- EvDesktop, EvDetail, BlogIndex, BlogPost, BlogAdmin).

-- 1. Events get a kind, for the Events page filters. Owners pick it when they
--    post an event; older events count as community events.
alter table public.venue_events
  add column kind text not null default 'community'
  constraint venue_events_kind check (kind in ('music', 'promo', 'contest', 'community'));

grant insert (kind) on public.venue_events to authenticated;
grant update (kind) on public.venue_events to authenticated;

-- The Events page lists every published cafe's upcoming events.
create index venue_events_ends_idx on public.venue_events (ends_at);

-- 2. Blog posts, written by Visita admins in Admin › Blog. The body is plain
--    text: a blank line between paragraphs, "## " for a heading and
--    "[cafe: slug]" on its own line for a live cafe card.
create table public.blog_posts (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique
               constraint blog_posts_slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  title        text not null check (char_length(trim(title)) between 5 and 120),
  type         text not null default 'guide' check (type in ('guide', 'spotlight', 'events')),
  -- A real person's name: first-hand posts rank better.
  author       text not null check (char_length(trim(author)) between 1 and 80),
  -- "visited 4–5 Dec", shown under the title.
  visited      text check (char_length(visited) <= 60),
  excerpt      text check (char_length(excerpt) <= 300),
  body         text not null default '' check (char_length(body) <= 40000),
  -- Cafes in the post, in order.
  venue_ids    uuid[] not null default '{}',
  status       text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_by   uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint blog_posts_published_at check (status = 'draft' or published_at is not null)
);

create index blog_posts_published_idx on public.blog_posts (published_at desc) where status = 'published';

create trigger blog_posts_set_updated_at
  before update on public.blog_posts
  for each row execute function public.set_updated_at();

alter table public.blog_posts enable row level security;

create policy "published posts are public"
  on public.blog_posts for select
  to anon, authenticated
  using (status = 'published' and published_at <= now());

create policy "admins read every post"
  on public.blog_posts for select
  to authenticated
  using ((select public.is_admin()));

create policy "admins write posts"
  on public.blog_posts for insert
  to authenticated
  with check ((select public.is_admin()));

create policy "admins edit posts"
  on public.blog_posts for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "admins delete posts"
  on public.blog_posts for delete
  to authenticated
  using ((select public.is_admin()));

grant select on public.blog_posts to anon, authenticated;
grant insert, update, delete on public.blog_posts to authenticated;
