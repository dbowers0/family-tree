-- Family Tree schema. Run this once in the Supabase SQL Editor.

-- ============ Tables ============

create table public.trees (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'New Family Tree',
  data jsonb not null default '{"people":{},"unions":[]}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.tree_shares (
  tree_id uuid not null references public.trees (id) on delete cascade,
  email text not null,
  role text not null check (role in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  primary key (tree_id, email)
);

-- ============ Row Level Security ============

alter table public.trees enable row level security;
alter table public.tree_shares enable row level security;

-- Helper functions use SECURITY DEFINER (bypassing RLS) so the trees and
-- tree_shares policies can reference each other without infinite recursion.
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

-- Owners can do everything with their own trees
create policy "trees: owner full access"
  on public.trees for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- People a tree is shared with (by email) can read it
create policy "trees: shared read"
  on public.trees for select
  using (public.my_share_role(id) is not null);

-- Editors can update shared trees
create policy "trees: shared edit"
  on public.trees for update
  using (public.my_share_role(id) = 'editor');

-- Owners manage the share list of their trees
create policy "shares: owner manages"
  on public.tree_shares for all
  using (public.is_tree_owner(tree_id))
  with check (public.is_tree_owner(tree_id));

-- Users can see share rows addressed to them (needed to learn their role)
create policy "shares: see own"
  on public.tree_shares for select
  using (lower(email) = lower(auth.jwt() ->> 'email'));

-- ============ Photo storage ============

insert into storage.buckets (id, name, public) values ('photos', 'photos', true);

create policy "photos: public read"
  on storage.objects for select
  using (bucket_id = 'photos');

create policy "photos: authenticated upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'photos');

create policy "photos: authenticated update"
  on storage.objects for update to authenticated
  using (bucket_id = 'photos');

create policy "photos: authenticated delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'photos');
