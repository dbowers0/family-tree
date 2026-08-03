-- ============================================================================
-- Comments on scrapbook albums.
-- Run once, after add-public-trees.sql (uses is_tree_owner / my_share_role).
--
-- Scoped to a TREE, not to the album itself, and that is the whole design
-- decision. A profile-owned album appears in every tree its person is linked
-- in: your wedding photos show up in your family's tree and in your wife's.
-- Comments keyed to the album alone would carry one side of the family's
-- remarks into the other's, to people who never chose to share anything with
-- each other. Keyed to (tree, album), each family talks among itself — the
-- same rule as family threads, and the same rule as everything else here.
--
-- The cost is that the same photo can carry two conversations. That is the
-- correct trade: a conversation belongs to the people having it, and the
-- alternative leaks across family lines that deliberately don't overlap.
--
-- Members only, viewers included: reading and commenting are what membership
-- is for. Public visitors never see the scrapbook at all.
-- ============================================================================

create table if not exists public.album_comments (
  id           uuid primary key default gen_random_uuid(),
  tree_id      uuid not null references public.trees(id) on delete cascade,
  person_id    text not null,          -- whose scrapbook, key into data->'people'
  album_id     text not null,          -- album within that scrapbook
  body         text not null check (char_length(body) between 1 and 2000),
  author_id    uuid references auth.users(id) on delete set null,
  author_email text,
  created_at   timestamptz not null default now()
);

create index if not exists album_comments_lookup
  on public.album_comments (tree_id, person_id, album_id, created_at);

alter table public.album_comments enable row level security;

drop policy if exists "album comments: readable by members" on public.album_comments;
create policy "album comments: readable by members"
  on public.album_comments for select to authenticated
  using (is_tree_owner(tree_id) or my_share_role(tree_id) is not null);

/* Any member may comment, but only as themselves. */
drop policy if exists "album comments: members write as selves" on public.album_comments;
create policy "album comments: members write as selves"
  on public.album_comments for insert to authenticated
  with check (
    (is_tree_owner(tree_id) or my_share_role(tree_id) is not null)
    and author_id = auth.uid()
  );

/* Your own, or anything if you own the tree. No updates: comments are
   deleted and rewritten rather than silently edited after the fact. */
drop policy if exists "album comments: author or owner deletes" on public.album_comments;
create policy "album comments: author or owner deletes"
  on public.album_comments for delete to authenticated
  using (author_id = auth.uid() or is_tree_owner(tree_id));

revoke all on public.album_comments from anon;
