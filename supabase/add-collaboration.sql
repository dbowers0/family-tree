-- ============================================================================
-- Collaborative editing, change history, and restore.
-- Run once in the Supabase SQL Editor.
--
-- Instead of overwriting the whole tree on every save, clients send a list of
-- *operations* ("set person ab12's occupation", "add a child to union u7").
-- The server applies them to whatever the current state is, inside one
-- transaction with the tree row locked. Two people editing at the same time
-- merge automatically as long as they didn't touch the same field.
--
-- Every apply also appends a row to tree_revisions, which gives us change
-- history and point-in-time restore for free.
-- ============================================================================

/* ---------- Schema ---------- */

alter table public.trees
  add column if not exists version bigint not null default 0;

create table if not exists public.tree_revisions (
  id           bigserial primary key,
  tree_id      uuid   not null references public.trees(id) on delete cascade,
  version      bigint not null,       -- the version this revision produced
  author_id    uuid   references auth.users(id) on delete set null,
  author_email text,                  -- denormalised so history survives deletion
  ops          jsonb  not null,       -- array of operations applied
  snapshot     jsonb,                 -- full tree data, written every 25 revisions
  created_at   timestamptz not null default now(),
  unique (tree_id, version)
);

create index if not exists tree_revisions_tree_version_idx
  on public.tree_revisions (tree_id, version desc);

alter table public.tree_revisions enable row level security;

-- Anyone who can read the tree can read its history. Writes only ever happen
-- through the SECURITY DEFINER functions below, so there is no insert policy.
drop policy if exists "read revisions of readable trees" on public.tree_revisions;
create policy "read revisions of readable trees"
  on public.tree_revisions for select
  using (is_tree_owner(tree_id) or my_share_role(tree_id) is not null);


/* ---------- Baseline snapshots ----------
   Trees that existed before this migration have data but no recorded history.
   Restore works by replaying ops forward from the nearest snapshot, so without
   a starting point it would rebuild them from an empty tree and lose everyone.
   Give every such tree a snapshot of its current state to build on.
   Safe to re-run: only fires for trees with no revisions yet.
------------------------------------------------------------------------- */

insert into public.tree_revisions (tree_id, version, author_id, author_email, ops, snapshot)
select t.id, t.version, t.owner_id, null, '[]'::jsonb, t.data
from public.trees t
where not exists (select 1 from public.tree_revisions r where r.tree_id = t.id);


/* ---------- Array helpers (unions and galleries are JSON arrays) ---------- */

create or replace function public._union_set(_unions jsonb, _uid text, _fields jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(case when u->>'id' = _uid then u || _fields else u end order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_unions, '[]'::jsonb)) with ordinality as t(u, ord);
$$;

create or replace function public._union_del(_unions jsonb, _uid text)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(u order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_unions, '[]'::jsonb)) with ordinality as t(u, ord)
  where u->>'id' <> _uid;
$$;

create or replace function public._union_child_add(_unions jsonb, _uid text, _pid text, _rel text)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(
    case when u->>'id' = _uid
      -- skip if this child is already attached (makes the op idempotent)
      then case when exists (
             select 1 from jsonb_array_elements(coalesce(u->'children','[]'::jsonb)) c
             where c->>'personId' = _pid)
           then u
           else jsonb_set(u, '{children}',
                  coalesce(u->'children','[]'::jsonb) ||
                  jsonb_build_object('personId', _pid, 'relation', coalesce(_rel,'biological')), true)
           end
      else u end order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_unions, '[]'::jsonb)) with ordinality as t(u, ord);
$$;

create or replace function public._union_child_del(_unions jsonb, _uid text, _pid text)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(
    case when u->>'id' = _uid
      then jsonb_set(u, '{children}', coalesce((
             select jsonb_agg(c order by cord)
             from jsonb_array_elements(coalesce(u->'children','[]'::jsonb)) with ordinality as k(c, cord)
             where c->>'personId' <> _pid), '[]'::jsonb), true)
      else u end order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_unions, '[]'::jsonb)) with ordinality as t(u, ord);
$$;

-- When a person is deleted, drop them from every union's partners and children,
-- then drop any union left with no partners at all.
create or replace function public._unions_strip_person(_unions jsonb, _pid text)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(u2 order by ord), '[]'::jsonb)
  from (
    select jsonb_set(
             jsonb_set(u, '{partners}', coalesce((
               select jsonb_agg(p order by pord)
               from jsonb_array_elements(coalesce(u->'partners','[]'::jsonb)) with ordinality as q(p, pord)
               where p #>> '{}' <> _pid), '[]'::jsonb), true),
             '{children}', coalesce((
               select jsonb_agg(c order by cord)
               from jsonb_array_elements(coalesce(u->'children','[]'::jsonb)) with ordinality as k(c, cord)
               where c->>'personId' <> _pid), '[]'::jsonb), true) as u2,
           ord
    from jsonb_array_elements(coalesce(_unions, '[]'::jsonb)) with ordinality as t(u, ord)
  ) s
  where jsonb_array_length(u2->'partners') > 0;
$$;

/* Generic "array of objects with an id" helpers, used for records. */

create or replace function public._arr_set(_arr jsonb, _id text, _fields jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(case when e->>'id' = _id then e || _fields else e end order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_arr, '[]'::jsonb)) with ordinality as t(e, ord);
$$;

create or replace function public._arr_del(_arr jsonb, _id text)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(e order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_arr, '[]'::jsonb)) with ordinality as t(e, ord)
  where e->>'id' <> _id;
$$;

/* Scrapbook: gallery is an array of albums, each with a photos array. */

create or replace function public._album_set(_gallery jsonb, _aid text, _fields jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(case when a->>'id' = _aid then a || _fields else a end order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_gallery, '[]'::jsonb)) with ordinality as t(a, ord);
$$;

create or replace function public._album_del(_gallery jsonb, _aid text)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(a order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_gallery, '[]'::jsonb)) with ordinality as t(a, ord)
  where a->>'id' <> _aid;
$$;

create or replace function public._photo_add(_gallery jsonb, _aid text, _photo jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(
    case when a->>'id' = _aid
      then case when exists (
             select 1 from jsonb_array_elements(coalesce(a->'photos','[]'::jsonb)) p
             where p->>'id' = _photo->>'id')
           then a
           else jsonb_set(a, '{photos}', coalesce(a->'photos','[]'::jsonb) || _photo, true)
           end
      else a end order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_gallery, '[]'::jsonb)) with ordinality as t(a, ord);
$$;

create or replace function public._photo_del(_gallery jsonb, _aid text, _photo_id text)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(
    case when a->>'id' = _aid
      then jsonb_set(a, '{photos}', coalesce((
             select jsonb_agg(p order by pord)
             from jsonb_array_elements(coalesce(a->'photos','[]'::jsonb)) with ordinality as k(p, pord)
             where p->>'id' <> _photo_id), '[]'::jsonb), true)
      else a end order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(_gallery, '[]'::jsonb)) with ordinality as t(a, ord);
$$;


/* ---------- The op interpreter ----------
   Pure: takes tree data + ops, returns new tree data. Used both by live saves
   and by replay when restoring an old version.

   Ops that target something already gone are skipped rather than raising --
   that is what makes concurrent edits merge instead of erroring out. It also
   means a delete beats a simultaneous edit, which is the documented behaviour.
------------------------------------------------------------------------- */

create or replace function public._apply_ops(_data jsonb, _ops jsonb)
returns jsonb language plpgsql immutable as $$
declare
  _op jsonb; _t text; _id text; _pid text; _aid text; _g jsonb;
begin
  _data := coalesce(_data, '{}'::jsonb);
  _data := jsonb_set(_data, '{people}', coalesce(_data->'people', '{}'::jsonb), true);
  _data := jsonb_set(_data, '{unions}', coalesce(_data->'unions', '[]'::jsonb), true);

  for _op in select value from jsonb_array_elements(coalesce(_ops, '[]'::jsonb))
  loop
    _t  := _op->>'t';
    _id := _op->>'id';

    -- people -------------------------------------------------------------
    if _t = 'person.add' then
      _data := jsonb_set(_data, array['people', _id], _op->'person', true);

    elsif _t = 'person.set' then
      if (_data->'people') ? _id then
        _data := jsonb_set(_data, array['people', _id],
                   (_data->'people'->_id) || (_op->'fields'), true);
      end if;

    elsif _t = 'person.del' then
      _data := jsonb_set(_data, '{people}', (_data->'people') - _id, true);
      _data := jsonb_set(_data, '{unions}', _unions_strip_person(_data->'unions', _id), true);

    -- scrapbook ----------------------------------------------------------
    elsif _t in ('person.album.add','person.album.set','person.album.del',
                 'person.photo.add','person.photo.del') then
      if (_data->'people') ? _id then
        _g   := coalesce(_data->'people'->_id->'gallery', '[]'::jsonb);
        _aid := _op->>'albumId';

        if _t = 'person.album.add' then
          if not exists (select 1 from jsonb_array_elements(_g) a where a->>'id' = _op->'album'->>'id') then
            _g := _g || (_op->'album');
          end if;
        elsif _t = 'person.album.set' then _g := _album_set(_g, _aid, _op->'fields');
        elsif _t = 'person.album.del' then _g := _album_del(_g, _aid);
        elsif _t = 'person.photo.add' then _g := _photo_add(_g, _aid, _op->'photo');
        elsif _t = 'person.photo.del' then _g := _photo_del(_g, _aid, _op->>'photoId');
        end if;

        _data := jsonb_set(_data, array['people', _id, 'gallery'], _g, true);
      end if;

    -- records / documents ------------------------------------------------
    elsif _t in ('person.record.add','person.record.set','person.record.del') then
      if (_data->'people') ? _id then
        _g := coalesce(_data->'people'->_id->'records', '[]'::jsonb);

        if _t = 'person.record.add' then
          if not exists (select 1 from jsonb_array_elements(_g) e where e->>'id' = _op->'record'->>'id') then
            _g := _g || (_op->'record');
          end if;
        elsif _t = 'person.record.set' then _g := _arr_set(_g, _op->>'recordId', _op->'fields');
        elsif _t = 'person.record.del' then _g := _arr_del(_g, _op->>'recordId');
        end if;

        _data := jsonb_set(_data, array['people', _id, 'records'], _g, true);
      end if;

    -- custom timeline events ----------------------------------------------
    elsif _t in ('person.event.add','person.event.set','person.event.del') then
      if (_data->'people') ? _id then
        _g := coalesce(_data->'people'->_id->'events', '[]'::jsonb);

        if _t = 'person.event.add' then
          if not exists (select 1 from jsonb_array_elements(_g) e where e->>'id' = _op->'event'->>'id') then
            _g := _g || (_op->'event');
          end if;
        elsif _t = 'person.event.set' then _g := _arr_set(_g, _op->>'eventId', _op->'fields');
        elsif _t = 'person.event.del' then _g := _arr_del(_g, _op->>'eventId');
        end if;

        _data := jsonb_set(_data, array['people', _id, 'events'], _g, true);
      end if;

    -- unions -------------------------------------------------------------
    elsif _t = 'union.add' then
      if not exists (select 1 from jsonb_array_elements(_data->'unions') u where u->>'id' = _id) then
        _data := jsonb_set(_data, '{unions}', (_data->'unions') || (_op->'union'), true);
      end if;

    elsif _t = 'union.set' then
      _data := jsonb_set(_data, '{unions}', _union_set(_data->'unions', _id, _op->'fields'), true);

    elsif _t = 'union.del' then
      _data := jsonb_set(_data, '{unions}', _union_del(_data->'unions', _id), true);

    elsif _t = 'union.child.add' then
      _pid := _op->>'personId';
      if (_data->'people') ? _pid then
        _data := jsonb_set(_data, '{unions}',
                   _union_child_add(_data->'unions', _id, _pid, _op->>'relation'), true);
      end if;

    elsif _t = 'union.child.del' then
      _data := jsonb_set(_data, '{unions}',
                 _union_child_del(_data->'unions', _id, _op->>'personId'), true);

    -- whole-tree ----------------------------------------------------------
    elsif _t = 'tree.replace' then      -- used by restore
      _data := _op->'data';
    end if;
  end loop;

  return _data;
end;
$$;


/* ---------- Live save ---------- */

create or replace function public.apply_tree_ops(
  _tree_id uuid,
  _ops     jsonb,
  _name    text default null
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  _role text;
  _data jsonb;
  _ver  bigint;
  _new  bigint;
  _uid  uuid := auth.uid();
  _email text;
  _nm    text;
  _last  record;
  _snap  jsonb;
begin
  if _uid is null then
    raise exception 'not signed in';
  end if;

  -- authorise: owners and editors only (SECURITY DEFINER bypasses RLS)
  if is_tree_owner(_tree_id) then
    _role := 'owner';
  else
    _role := my_share_role(_tree_id);
  end if;
  if _role is null or _role not in ('owner', 'editor') then
    raise exception 'you do not have permission to edit this tree';
  end if;

  -- lock the row: this is what makes concurrent saves safe
  select data, version, name into _data, _ver, _nm
  from trees where id = _tree_id for update;
  if not found then
    raise exception 'tree not found';
  end if;

  if (_ops is null or jsonb_array_length(_ops) = 0)
     and (_name is null or _name = _nm) then
    return jsonb_build_object('version', _ver, 'data', _data, 'name', _nm);
  end if;

  _data := _apply_ops(_data, _ops);
  _new  := _ver + 1;

  select email into _email from auth.users where id = _uid;

  update trees
     set data = _data,
         version = _new,
         name = coalesce(_name, name),
         updated_at = now()
   where id = _tree_id
   returning name into _nm;

  -- Snapshot every 25 revisions so restore never replays a long chain.
  if _new % 25 = 0 then _snap := _data; end if;

  -- Coalesce rapid successive saves by the same person into one history entry,
  -- otherwise typing a bio would produce forty "edited Uncle Ray" rows.
  select * into _last
  from tree_revisions
  where tree_id = _tree_id and version = _ver
  limit 1;

  if _last.id is not null
     and _last.author_id is not distinct from _uid
     and _last.created_at > now() - interval '2 minutes'
     and _last.snapshot is null
  then
    update tree_revisions
       set ops = _last.ops || _ops,
           version = _new,
           snapshot = _snap,
           created_at = now()
     where id = _last.id;
  else
    insert into tree_revisions (tree_id, version, author_id, author_email, ops, snapshot)
    values (_tree_id, _new, _uid, _email, _ops, _snap);
  end if;

  return jsonb_build_object('version', _new, 'data', _data, 'name', _nm);
end;
$$;


/* ---------- Point-in-time state ---------- */

create or replace function public.tree_state_at(_tree_id uuid, _version bigint)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  _base jsonb := '{"people":{},"unions":[]}'::jsonb;
  _from bigint := 0;
  _r    record;
begin
  if not (is_tree_owner(_tree_id) or my_share_role(_tree_id) is not null) then
    raise exception 'you do not have access to this tree';
  end if;

  -- nearest snapshot at or before the target
  select version, snapshot into _from, _base
  from tree_revisions
  where tree_id = _tree_id and version <= _version and snapshot is not null
  order by version desc
  limit 1;

  if _from is null then
    _from := 0;
    _base := '{"people":{},"unions":[]}'::jsonb;
  end if;

  -- replay forward
  for _r in
    select ops from tree_revisions
    where tree_id = _tree_id and version > _from and version <= _version
    order by version asc
  loop
    _base := _apply_ops(_base, _r.ops);
  end loop;

  return _base;
end;
$$;


/* ---------- Restore ----------
   Non-destructive: writes the old state as a *new* revision, so the restore
   itself shows up in history and can be undone the same way.
------------------------------------------------------------------------- */

create or replace function public.restore_tree_revision(_tree_id uuid, _version bigint)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  _old jsonb;
begin
  _old := tree_state_at(_tree_id, _version);
  return apply_tree_ops(
    _tree_id,
    jsonb_build_array(jsonb_build_object('t', 'tree.replace', 'data', _old, 'from', _version))
  );
end;
$$;


/* ---------- Grants ---------- */

revoke execute on function public.apply_tree_ops(uuid, jsonb, text)   from anon, public;
revoke execute on function public.tree_state_at(uuid, bigint)         from anon, public;
revoke execute on function public.restore_tree_revision(uuid, bigint) from anon, public;

grant execute on function public.apply_tree_ops(uuid, jsonb, text)   to authenticated;
grant execute on function public.tree_state_at(uuid, bigint)         to authenticated;
grant execute on function public.restore_tree_revision(uuid, bigint) to authenticated;


/* ---------- Realtime ----------
   Lets an open tab hear about someone else's save within a second or so,
   instead of waiting for the next window-focus refresh. RLS still applies:
   subscribers only receive rows they are allowed to read.
------------------------------------------------------------------------- */

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trees'
     )
  then
    alter publication supabase_realtime add table public.trees;
  end if;
end
$$;
