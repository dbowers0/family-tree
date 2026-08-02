-- ============================================================================
-- Precomputed indexes for the public directory.
-- Run once in the Supabase SQL Editor, after add-public-browse.sql.
--
-- Both Explore queries previously scanned the people JSON of every public tree
-- on every keystroke. This replaces that with two maintained tables:
--
--   tree_summaries — one row per public tree (counts, surnames, places, era)
--   public_people  — one row per person in a public tree, for name search
--
-- Kept fresh by a trigger on `trees`, so every write path is covered — ops
-- saves, restores, imports, blind overwrites — rather than only the ones we
-- remembered to call a refresh from.
--
-- Only PUBLIC trees are indexed. Editing a private tree does no extra work at
-- all, and making a tree private deletes its rows.
-- ============================================================================

create extension if not exists pg_trgm;

/* ---------- Storage ---------- */

create table if not exists public.tree_summaries (
  tree_id      uuid primary key references public.trees(id) on delete cascade,
  people_count int not null default 0,
  surnames     text[] not null default '{}',
  places       text[] not null default '{}',
  earliest     text,
  latest       text,
  refreshed_at timestamptz not null default now()
);

create table if not exists public.public_people (
  tree_id     uuid not null references public.trees(id) on delete cascade,
  person_id   text not null,
  first_name  text,
  last_name   text,
  birth_date  text,
  death_date  text,
  birth_place text,
  full_name   text,          -- lowercased "first last", what search matches on
  primary key (tree_id, person_id)
);

create index if not exists public_people_name_idx
  on public.public_people using gin (full_name gin_trgm_ops);
create index if not exists public_people_last_idx
  on public.public_people (last_name);

-- Reached only through the SECURITY DEFINER functions below; deny direct access.
alter table public.tree_summaries enable row level security;
alter table public.public_people  enable row level security;


/* ---------- Refresh one tree ---------- */

create or replace function public.refresh_public_index(_tree_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  _data jsonb;
  _is_public boolean;
begin
  select data, visibility = 'public' into _data, _is_public
  from trees where id = _tree_id;

  -- Private (or gone): drop whatever we had cached.
  if not coalesce(_is_public, false) then
    delete from tree_summaries where tree_id = _tree_id;
    delete from public_people  where tree_id = _tree_id;
    return;
  end if;

  -- people index
  delete from public_people where tree_id = _tree_id;
  insert into public_people (tree_id, person_id, first_name, last_name,
                             birth_date, death_date, birth_place, full_name)
  select
    _tree_id,
    p.key,
    nullif(trim(p.value ->> 'firstName'), ''),
    nullif(trim(p.value ->> 'lastName'), ''),
    nullif(p.value ->> 'birthDate', ''),
    nullif(p.value ->> 'deathDate', ''),
    nullif(trim(p.value ->> 'birthPlace'), ''),
    lower(trim(concat_ws(' ', p.value ->> 'firstName', p.value ->> 'lastName')))
  from jsonb_each(coalesce(_data -> 'people', '{}'::jsonb)) as p(key, value);

  -- tree summary
  insert into tree_summaries (tree_id, people_count, surnames, places, earliest, latest, refreshed_at)
  select
    _tree_id,
    (select count(*)::int from public_people where tree_id = _tree_id),
    coalesce((select array_agg(x order by n desc, x)
              from (select last_name x, count(*) n from public_people
                    where tree_id = _tree_id and last_name is not null
                    group by last_name order by n desc, last_name limit 4) q), '{}'),
    coalesce((select array_agg(x order by n desc, x)
              from (select birth_place x, count(*) n from public_people
                    where tree_id = _tree_id and birth_place is not null
                    group by birth_place order by n desc, birth_place limit 3) q), '{}'),
    (select min(left(birth_date, 4)) from public_people where tree_id = _tree_id and birth_date is not null),
    (select max(left(birth_date, 4)) from public_people where tree_id = _tree_id and birth_date is not null),
    now()
  on conflict (tree_id) do update set
    people_count = excluded.people_count,
    surnames     = excluded.surnames,
    places       = excluded.places,
    earliest     = excluded.earliest,
    latest       = excluded.latest,
    refreshed_at = now();
end;
$$;


/* ---------- Keep it fresh ----------
   On the table rather than inside apply_tree_ops, so imports, restores and
   any future write path stay covered without remembering to call anything. */

create or replace function public.trees_public_index_sync()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  perform refresh_public_index(new.id);
  return new;
end;
$$;

drop trigger if exists trees_public_index_sync on public.trees;
create trigger trees_public_index_sync
  after insert or update of data, visibility on public.trees
  for each row execute function public.trees_public_index_sync();


/* ---------- Backfill anything already public ---------- */

select public.refresh_public_index(id) from public.trees where visibility = 'public';


/* ---------- Read paths now hit the indexes ---------- */

create or replace function public.browse_public_trees(
  _query text default null,
  _sort  text default 'updated',
  _limit int  default 24,
  _offset int default 0
)
returns table (
  tree_id      uuid,
  tree_name    text,
  people_count int,
  surnames     text[],
  places       text[],
  earliest     text,
  latest       text,
  updated_at   timestamptz,
  total_count  bigint
)
language sql stable security definer
set search_path = public
as $$
  with filtered as (
    -- name/visibility/updated_at come from `trees` so a rename or a
    -- privacy change takes effect immediately, with no reindex
    select t.id, t.name, s.people_count, s.surnames, s.places,
           s.earliest, s.latest, t.updated_at
    from trees t
    join tree_summaries s on s.tree_id = t.id
    where t.visibility = 'public'
      and s.people_count >= 3
      and (
        _query is null or trim(_query) = ''
        or t.name ilike '%' || trim(_query) || '%'
        or exists (select 1 from unnest(s.surnames) x where x ilike trim(_query) || '%')
      )
  )
  select id, name, people_count, surnames, places, earliest, latest, updated_at,
         count(*) over () as total_count
  from filtered
  order by
    case when _sort = 'largest' then people_count end desc nulls last,
    case when _sort in ('newest','updated') then updated_at end desc nulls last,
    name
  limit greatest(1, least(_limit, 60))
  offset greatest(0, _offset);
$$;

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
  select p.tree_id, t.name, p.person_id, p.first_name, p.last_name,
         p.birth_date, p.death_date, p.birth_place, s.people_count
  from public_people p
  join trees t on t.id = p.tree_id
  join tree_summaries s on s.tree_id = p.tree_id
  cross join q
  where length(q.term) >= 2
    and t.visibility = 'public'
    and p.full_name like '%' || q.term || '%'
  order by
    case when p.full_name like q.term || '%' then 0 else 1 end,
    p.last_name, p.first_name
  limit greatest(1, least(_limit, 100));
$$;

revoke execute on function public.refresh_public_index(uuid) from anon, public;
grant  execute on function public.browse_public_trees(text, text, int, int) to authenticated;
grant  execute on function public.search_public_people(text, int)           to authenticated;
