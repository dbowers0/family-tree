-- ============================================================================
-- Family threads: per-tree discussion topics with replies.
-- Run once in the Supabase SQL Editor, after add-public-trees.sql (it uses
-- is_tree_owner and my_share_role from there).
--
-- Access follows the same rule as documents and change history: anyone the
-- tree is shared with — viewer, editor or owner — can read and post. Public
-- visitors to a public tree get none of it. A family conversation is for the
-- family, not for whoever finds the tree in search.
--
-- Threads are deliberately NOT part of the tree's jsonb blob: they don't
-- version with the tree, a restore shouldn't delete a conversation, and rows
-- give us per-post authorship and RLS for free.
-- ============================================================================

create table if not exists public.tree_threads (
  id           uuid primary key default gen_random_uuid(),
  tree_id      uuid not null references public.trees(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  body         text not null default '' check (char_length(body) <= 10000),
  author_id    uuid references auth.users(id) on delete set null,
  author_email text,
  created_at   timestamptz not null default now(),
  -- kept current by trigger, so the list can sort by activity without joins
  last_post_at timestamptz not null default now(),
  reply_count  int not null default 0
);

create table if not exists public.tree_thread_posts (
  id           uuid primary key default gen_random_uuid(),
  thread_id    uuid not null references public.tree_threads(id) on delete cascade,
  -- duplicated from the thread so RLS never needs a join
  tree_id      uuid not null references public.trees(id) on delete cascade,
  body         text not null check (char_length(body) between 1 and 10000),
  author_id    uuid references auth.users(id) on delete set null,
  author_email text,
  created_at   timestamptz not null default now()
);

create index if not exists tree_threads_by_tree
  on public.tree_threads (tree_id, last_post_at desc);
create index if not exists tree_thread_posts_by_thread
  on public.tree_thread_posts (thread_id, created_at);

/* ---------- activity bookkeeping ---------- */

create or replace function public._thread_touch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update tree_threads
       set last_post_at = new.created_at,
           reply_count  = reply_count + 1
     where id = new.thread_id;
    return new;
  elsif tg_op = 'DELETE' then
    update tree_threads
       set reply_count = greatest(0, reply_count - 1)
     where id = old.thread_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists thread_posts_touch on public.tree_thread_posts;
create trigger thread_posts_touch
  after insert or delete on public.tree_thread_posts
  for each row execute function public._thread_touch();

/* ---------- RLS ---------- */

alter table public.tree_threads enable row level security;
alter table public.tree_thread_posts enable row level security;

-- read: any member (owner or shared, any role)
drop policy if exists "threads: readable by members" on public.tree_threads;
create policy "threads: readable by members"
  on public.tree_threads for select to authenticated
  using (is_tree_owner(tree_id) or my_share_role(tree_id) is not null);

drop policy if exists "posts: readable by members" on public.tree_thread_posts;
create policy "posts: readable by members"
  on public.tree_thread_posts for select to authenticated
  using (is_tree_owner(tree_id) or my_share_role(tree_id) is not null);

-- write: any member, but only as themselves
drop policy if exists "threads: members create as selves" on public.tree_threads;
create policy "threads: members create as selves"
  on public.tree_threads for insert to authenticated
  with check (
    (is_tree_owner(tree_id) or my_share_role(tree_id) is not null)
    and author_id = auth.uid()
  );

drop policy if exists "posts: members create as selves" on public.tree_thread_posts;
create policy "posts: members create as selves"
  on public.tree_thread_posts for insert to authenticated
  with check (
    (is_tree_owner(tree_id) or my_share_role(tree_id) is not null)
    and author_id = auth.uid()
    -- the duplicated tree_id must actually be the thread's tree
    and exists (select 1 from tree_threads t
                where t.id = thread_id and t.tree_id = tree_thread_posts.tree_id)
  );

-- delete: your own, or anything if you own the tree
drop policy if exists "threads: author or owner deletes" on public.tree_threads;
create policy "threads: author or owner deletes"
  on public.tree_threads for delete to authenticated
  using (author_id = auth.uid() or is_tree_owner(tree_id));

drop policy if exists "posts: author or owner deletes" on public.tree_thread_posts;
create policy "posts: author or owner deletes"
  on public.tree_thread_posts for delete to authenticated
  using (author_id = auth.uid() or is_tree_owner(tree_id));

-- no update policies: posts can't be edited in v1, only deleted.
