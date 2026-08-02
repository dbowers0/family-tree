-- ============================================================================
-- Cross-tree suggestions: finding relatives in public trees.
-- Run once in the Supabase SQL Editor, after add-public-index.sql.
--
-- Two pieces:
--   candidate lookup — given the surnames/years in your tree, which public
--     trees contain plausible name matches? Cheap and indexed; the actual
--     matching and corroboration happens client-side against the redacted
--     public copies, so no private data is involved at any point.
--   suggestion_feedback — remembers what you accepted or dismissed, so a
--     rescan doesn't keep proposing the same thing.
--
-- Note this only ever reads PUBLIC trees. Your own tree is never exposed to
-- anyone, and the owner of a public tree learns nothing about who matched it.
-- ============================================================================

/* ---------- Which public trees are worth looking at? ----------
   Takes [{ "last": "crawford", "year": 1948 }, ...] from your tree and
   returns the public trees with plausible matches, best first. */

/* _exclude is the caller's own tree. A public tree is a perfect match for
   itself, so without this it always ranks first and burns one of the few
   candidate slots — the client used to filter it out only after the LIMIT had
   already been applied, quietly costing a real candidate every scan. */

drop function if exists public.find_candidate_trees(jsonb, int);

create or replace function public.find_candidate_trees(
  _probes  jsonb,
  _limit   int  default 5,
  _exclude uuid default null
)
returns table (
  tree_id   uuid,
  tree_name text,
  hits      bigint
)
language sql stable security definer
set search_path = public
as $$
  with probe as (
    select lower(trim(p ->> 'last')) as last_name,
           nullif(p ->> 'year', '')::int as year
    from jsonb_array_elements(coalesce(_probes, '[]'::jsonb)) as p
    where coalesce(trim(p ->> 'last'), '') <> ''
  )
  select pp.tree_id, t.name, count(distinct pp.person_id) as hits
  from public_people pp
  join trees t on t.id = pp.tree_id
  join probe on lower(pp.last_name) = probe.last_name
  where t.visibility = 'public'
    and (_exclude is null or pp.tree_id <> _exclude)
    and (
      probe.year is null
      or pp.birth_date is null
      -- ±2 years, matching the client-side scorer
      or abs(coalesce(nullif(left(pp.birth_date, 4), '')::int, probe.year) - probe.year) <= 2
    )
  group by pp.tree_id, t.name
  order by hits desc
  limit greatest(1, least(_limit, 15));
$$;


/* ---------- Remember decisions ---------- */

create table if not exists public.suggestion_feedback (
  tree_id          uuid not null references public.trees(id) on delete cascade,
  person_id        text not null,   -- the person in YOUR tree the suggestion hung off
  source_tree_id   uuid not null references public.trees(id) on delete cascade,
  source_person_id text not null,   -- the person in THEIR tree being proposed
  kind             text not null,   -- 'relative' | 'field'
  status           text not null check (status in ('accepted', 'dismissed')),
  decided_by       uuid references auth.users(id) on delete set null,
  decided_at       timestamptz not null default now(),
  primary key (tree_id, person_id, source_tree_id, source_person_id, kind)
);

alter table public.suggestion_feedback enable row level security;

drop policy if exists "feedback: readable by tree members" on public.suggestion_feedback;
create policy "feedback: readable by tree members"
  on public.suggestion_feedback for select
  to authenticated
  using (is_tree_owner(tree_id) or my_share_role(tree_id) is not null);

drop policy if exists "feedback: writable by editors" on public.suggestion_feedback;
create policy "feedback: writable by editors"
  on public.suggestion_feedback for all
  to authenticated
  using (is_tree_owner(tree_id) or my_share_role(tree_id) = 'editor')
  with check (is_tree_owner(tree_id) or my_share_role(tree_id) = 'editor');

revoke execute on function public.find_candidate_trees(jsonb, int, uuid) from anon, public;
grant  execute on function public.find_candidate_trees(jsonb, int, uuid) to authenticated;
