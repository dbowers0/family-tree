-- ============================================================================
-- Browsing the public tree directory.
-- Run once in the Supabase SQL Editor, after add-public-redaction.sql.
--
-- A list of tree names is useless for discovery — "Crawford Tree" tells a
-- visitor nothing. What people actually scan for is surnames, places and era,
-- so the directory summarises each public tree by those instead.
--
-- Deliberately NOT returned: the owner's identity. The obvious card footer
-- would be "by someone@example.com", which publishes your family's email
-- addresses to everyone browsing. Attribution can come later, once people
-- have display names.
--
-- Scale note: this scans the people JSON of every public tree on each call.
-- Fine for now; past a few hundred public trees this wants a summary table
-- refreshed when apply_tree_ops runs.
-- ============================================================================

create or replace function public.browse_public_trees(
  _query text default null,
  _sort  text default 'updated',   -- updated | largest | newest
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
  with people as (
    select t.id, t.name, t.updated_at, p.value as person
    from trees t
    cross join lateral jsonb_each(coalesce(t.data -> 'people', '{}'::jsonb)) as p(key, value)
    where t.visibility = 'public'
  ),
  summary as (
    select
      id,
      name,
      updated_at,
      count(*)::int as people_count,
      -- most common surnames, best first
      (array(
        select nullif(trim(person ->> 'lastName'), '')
        from people p2
        where p2.id = people.id and nullif(trim(p2.person ->> 'lastName'), '') is not null
        group by nullif(trim(person ->> 'lastName'), '')
        order by count(*) desc, 1
        limit 4
      )) as surnames,
      -- most common birth places
      (array(
        select nullif(trim(person ->> 'birthPlace'), '')
        from people p3
        where p3.id = people.id and nullif(trim(p3.person ->> 'birthPlace'), '') is not null
        group by nullif(trim(person ->> 'birthPlace'), '')
        order by count(*) desc, 1
        limit 3
      )) as places,
      min(nullif(left(person ->> 'birthDate', 4), '')) as earliest,
      max(nullif(left(person ->> 'birthDate', 4), '')) as latest
    from people
    group by id, name, updated_at
  ),
  filtered as (
    select * from summary
    -- quality bar: near-empty trees stay reachable by link and people search,
    -- but don't make the directory look abandoned
    where people_count >= 3
      and (
        _query is null or trim(_query) = '' or
        name ilike '%' || trim(_query) || '%' or
        exists (select 1 from unnest(surnames) s where s ilike trim(_query) || '%')
      )
  )
  select
    id, name, people_count, surnames, places, earliest, latest, updated_at,
    count(*) over () as total_count
  from filtered
  order by
    case when _sort = 'largest' then people_count end desc nulls last,
    case when _sort = 'newest'  then updated_at   end desc nulls last,
    case when _sort = 'updated' then updated_at   end desc nulls last,
    name
  limit greatest(1, least(_limit, 60))
  offset greatest(0, _offset);
$$;

revoke execute on function public.browse_public_trees(text, text, int, int) from anon, public;
grant  execute on function public.browse_public_trees(text, text, int, int) to authenticated;
