-- ============================================================================
-- Person claims: linking a node in a tree to a real person's email.
-- Run once in the Supabase SQL Editor, after add-public-trees.sql (uses
-- is_tree_owner and my_share_role from there).
--
-- v1 is deliberately a label, not a mechanism. The owner records who a node
-- is; nothing syncs yet. That comes later, and the mutual-consent handshake
-- has to land BEFORE it does — an owner asserting "this node is alice@..."
-- is harmless while it's only a label, but the moment a profile flows into
-- the node, a wrong guess pushes someone's real data onto a stranger.
--
-- Deliberately its own table rather than a field in the tree jsonb:
--   * redact_tree_data strips socials/scrapbook/records/timeline from public
--     trees, but names and dates stay visible. An email must never be in
--     something that public.
--   * RLS here is absolute: no anon access at all, members only.
--   * claims survive a tree restore, which reverts the jsonb.
-- ============================================================================

create table if not exists public.person_claims (
  tree_id     uuid not null references public.trees(id) on delete cascade,
  person_id   text not null,                 -- key into trees.data->'people'
  email       text not null,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (tree_id, person_id)           -- a node is at most one person
);

-- ...and within one tree, a person is at most one node. Across trees the same
-- email may of course appear many times: that is the whole point.
create unique index if not exists person_claims_one_node_per_email
  on public.person_claims (tree_id, lower(email));

alter table public.person_claims enable row level security;

-- read: members only. Never anon, never a public-tree visitor.
drop policy if exists "claims: readable by members" on public.person_claims;
create policy "claims: readable by members"
  on public.person_claims for select to authenticated
  using (is_tree_owner(tree_id) or my_share_role(tree_id) is not null);

-- write: owner only, in v1. Editors can change the tree but not assert who
-- someone is.
drop policy if exists "claims: owner writes" on public.person_claims;
create policy "claims: owner writes"
  on public.person_claims for all to authenticated
  using (is_tree_owner(tree_id))
  with check (is_tree_owner(tree_id));

revoke all on public.person_claims from anon;
