-- ============================================================================
-- Public / private trees.
-- Run once in the Supabase SQL Editor, after add-collaboration.sql.
--
-- A public tree is readable by any signed-in Stemmatix user and findable
-- through search. Two things deliberately stay members-only:
--
--   * documents & records — the private storage bucket already checks tree
--     membership, so public visitors simply can't mint signed URLs
--   * change history — every revision row carries an editor's email address,
--     and publishing a tree shouldn't publish the family's contact details
--
-- Editing is unchanged: public means viewable, never editable.
-- ============================================================================

alter table public.trees
  add column if not exists visibility text not null default 'private'
    check (visibility in ('private', 'public'));

create index if not exists trees_public_idx
  on public.trees (visibility) where visibility = 'public';


/* ---------- Read access ----------
   Owner, or shared with you, or the tree is public. Kept as a SECURITY
   DEFINER helper so policies never re-query trees from inside a trees
   policy (that recursion is what broke the original schema). */

create or replace function public.is_tree_public(_tree_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from trees where id = _tree_id and visibility = 'public');
$$;

drop policy if exists "read own or shared trees" on public.trees;
drop policy if exists "read trees" on public.trees;
create policy "read trees"
  on public.trees for select
  to authenticated
  using (
    owner_id = auth.uid()
    or my_share_role(id) is not null
    or visibility = 'public'
  );


/* ---------- Change history stays members-only ----------
   Public viewers get the tree, not the list of who edited it. */

drop policy if exists "read revisions of readable trees" on public.tree_revisions;
create policy "read revisions of readable trees"
  on public.tree_revisions for select
  to authenticated
  using (is_tree_owner(tree_id) or my_share_role(tree_id) is not null);


/* ---------- Only the owner flips visibility ---------- */

create or replace function public.set_tree_visibility(_tree_id uuid, _visibility text)
returns text
language plpgsql security definer
set search_path = public
as $$
begin
  if _visibility not in ('private', 'public') then
    raise exception 'visibility must be private or public';
  end if;
  if not is_tree_owner(_tree_id) then
    raise exception 'only the tree owner can change who can see it';
  end if;

  update trees set visibility = _visibility, updated_at = now() where id = _tree_id;
  return _visibility;
end;
$$;


/* ---------- Search across public trees ----------
   Walks the people in every public tree and returns matches. Fine at current
   scale; if public trees grow into the thousands this becomes a materialised
   name index rather than a scan. */

create or replace function public.search_public_people(_query text, _limit int default 40)
returns table (
  tree_id uuid,
  tree_name text,
  person_id text,
  first_name text,
  last_name text,
  birth_date text,
  death_date text,
  birth_place text,
  people_count int
)
language sql stable security definer
set search_path = public
as $$
  with q as (select lower(trim(_query)) as term)
  select
    t.id,
    t.name,
    p.key,
    p.value->>'firstName',
    p.value->>'lastName',
    p.value->>'birthDate',
    p.value->>'deathDate',
    p.value->>'birthPlace',
    (select count(*)::int from jsonb_each(t.data->'people'))
  from trees t
  cross join q
  cross join lateral jsonb_each(coalesce(t.data->'people', '{}'::jsonb)) as p(key, value)
  where t.visibility = 'public'
    and length(q.term) >= 2
    and lower(trim(concat_ws(' ', p.value->>'firstName', p.value->>'lastName'))) like '%' || q.term || '%'
  order by
    -- names starting with the term first, then alphabetical
    case when lower(coalesce(p.value->>'firstName','')) like q.term || '%' then 0 else 1 end,
    p.value->>'lastName', p.value->>'firstName'
  limit greatest(1, least(_limit, 100));
$$;

revoke execute on function public.search_public_people(text, int) from anon, public;
revoke execute on function public.set_tree_visibility(uuid, text)  from anon, public;
grant  execute on function public.search_public_people(text, int) to authenticated;
grant  execute on function public.set_tree_visibility(uuid, text)  to authenticated;
