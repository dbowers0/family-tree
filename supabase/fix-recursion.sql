-- FIX: "infinite recursion detected in policy for relation trees"
-- Run this once in the Supabase SQL Editor. Safe to run on your existing project.
-- Cause: trees policies queried tree_shares, whose policies queried trees — a loop.
-- Fix: helper functions with SECURITY DEFINER bypass RLS, breaking the cycle.

drop policy if exists "trees: shared read" on public.trees;
drop policy if exists "trees: shared edit" on public.trees;
drop policy if exists "shares: owner manages" on public.tree_shares;

create or replace function public.my_share_role(_tree_id uuid)
returns text
language sql security definer stable
set search_path = public
as $$
  select s.role from public.tree_shares s
  where s.tree_id = _tree_id
    and lower(s.email) = lower(auth.jwt() ->> 'email')
  limit 1;
$$;

create or replace function public.is_tree_owner(_tree_id uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (select 1 from public.trees t where t.id = _tree_id and t.owner_id = auth.uid());
$$;

create policy "trees: shared read"
  on public.trees for select
  using (public.my_share_role(id) is not null);

create policy "trees: shared edit"
  on public.trees for update
  using (public.my_share_role(id) = 'editor');

create policy "shares: owner manages"
  on public.tree_shares for all
  using (public.is_tree_owner(tree_id))
  with check (public.is_tree_owner(tree_id));
