-- ============================================================================
-- Central profiles: one source of truth per living person.
-- Run once in the Supabase SQL Editor, after add-claims.sql.
--
-- You maintain your own details in one place; every tree that has linked a
-- node to your email shows them. Change your photo once and it changes
-- everywhere, instead of five relatives each holding a stale copy.
--
-- The merge happens at READ time, in get_tree_for_viewer, rather than by
-- copying your details into each tree. Copies drift, and a tree restore would
-- silently revert them to whatever was true last March. Overlaying on read
-- means there is exactly one stored value and no synchronisation to go wrong.
--
-- What the profile owns (identity — yours to state):
--   names, gender, birth date, birthplace, occupation, bio, photo,
--   social links, scrapbook
-- What the tree keeps (claims about you, or someone else's work):
--   relationships, research notes, documents, timeline events,
--   death details
-- A union is an assertion about a family, and notes are the researcher's
-- writing. Neither belongs to the person being described.
-- ============================================================================

create table if not exists public.profiles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text not null,
  first_name  text not null default '',
  middle_name text not null default '',
  last_name   text not null default '',
  gender      text not null default '',
  birth_date  text not null default '',
  birth_place text not null default '',
  occupation  text not null default '',
  bio         text not null default '',
  photo       text not null default '',
  socials     jsonb not null default '{}'::jsonb,
  gallery     jsonb not null default '[]'::jsonb,   -- scrapbook albums
  updated_at  timestamptz not null default now()
);

-- claims are recorded by email, so that is the join key
create unique index if not exists profiles_email_key on public.profiles (lower(email));

alter table public.profiles enable row level security;

/* Strictly your own row. Nobody reads anyone else's profile directly — the
   overlay below runs security definer, so trees see what they need without
   the table ever being exposed. */
drop policy if exists "profiles: own row" on public.profiles;
create policy "profiles: own row"
  on public.profiles for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and lower(email) = lower(auth.jwt() ->> 'email'));

revoke all on public.profiles from anon;


/* ---------- The overlay ----------
   For every claimed node in this tree, replace the profile-owned fields with
   the linked person's own values. Fields they have left blank fall through to
   whatever the tree holds, so a half-filled profile never erases a
   relative's careful research. */

create or replace function public.apply_profiles(_tree_id uuid, _data jsonb)
returns jsonb
language sql stable
as $$
  select case when _data is null then _data else
    jsonb_set(_data, '{people}', (
      select coalesce(jsonb_object_agg(
        t.k,
        case when p.user_id is null then t.v else
          t.v || jsonb_strip_nulls(jsonb_build_object(
            'firstName',  nullif(p.first_name, ''),
            'middleName', nullif(p.middle_name, ''),
            'lastName',   nullif(p.last_name, ''),
            'gender',     nullif(p.gender, ''),
            'birthDate',  nullif(p.birth_date, ''),
            'birthPlace', nullif(p.birth_place, ''),
            'occupation', nullif(p.occupation, ''),
            'bio',        nullif(p.bio, ''),
            'photo',      nullif(p.photo, ''),
            'socials',    case when p.socials  = '{}'::jsonb then null else p.socials end,
            'gallery',    case when p.gallery = '[]'::jsonb then null else p.gallery end
          ))
        end
      ), '{}'::jsonb)
      from jsonb_each(coalesce(_data -> 'people', '{}'::jsonb)) as t(k, v)
      left join person_claims pc on pc.tree_id = _tree_id and pc.person_id = t.k
      left join profiles p on lower(p.email) = lower(pc.email)
    ), true)
  end;
$$;

/* Which fields a given node refuses to accept edits for, because the linked
   person owns them. Used by the write path below. */
create or replace function public.profile_owned_fields(_tree_id uuid, _person_id text)
returns text[]
language sql stable
as $$
  select case when exists (
    select 1 from person_claims pc
    join profiles p on lower(p.email) = lower(pc.email)
    where pc.tree_id = _tree_id and pc.person_id = _person_id
  )
  then array['firstName','middleName','lastName','gender','birthDate','birthPlace',
             'occupation','bio','photo','socials','gallery']
  else array[]::text[] end;
$$;


/* ---------- Write path ----------
   Strip edits to profile-owned fields before they are applied. Without this
   the stored copy and the profile would disagree, and every reader would see
   the profile win — an edit that appears to work, silently doesn't, and
   leaves the tree holding a value nobody can see. Better to drop it here.

   Ops are rewritten rather than rejected: a save usually carries several
   changes, and one to a locked field shouldn't discard the rest. A person.set
   left with no fields is dropped entirely. */

create or replace function public.strip_profile_owned_ops(_tree_id uuid, _ops jsonb)
returns jsonb
language sql stable
as $$
  select coalesce(jsonb_agg(op order by ord), '[]'::jsonb)
  from (
    select case
      when op ->> 't' in ('person.set', 'person.album.add', 'person.album.set',
                          'person.album.del', 'person.photo.add', 'person.photo.del')
       and cardinality(profile_owned_fields(_tree_id, op ->> 'id')) > 0
      then case
        when op ->> 't' <> 'person.set' then null          -- scrapbook ops: drop outright
        else (
          select case when f = '{}'::jsonb then null
                 else jsonb_set(op, '{fields}', f) end
          from (select coalesce((
                 select jsonb_object_agg(k, v)
                 from jsonb_each(op -> 'fields') as e(k, v)
                 where not (k = any (profile_owned_fields(_tree_id, op ->> 'id')))
               ), '{}'::jsonb) as f) s
        )
      end
      else op
    end as op, ord
    from jsonb_array_elements(coalesce(_ops, '[]'::jsonb)) with ordinality as t(op, ord)
  ) k
  where op is not null;
$$;


/* ---------- Read path ----------
   Overlay first, then redact: a public visitor must not see the social links
   or scrapbook a profile supplied any more than the ones a tree stored. */

create or replace function public.get_tree_for_viewer(_tree_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  _t record;
  _merged jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;

  select * into _t from trees where id = _tree_id;
  if not found then
    raise exception 'tree not found';
  end if;

  _merged := apply_profiles(_tree_id, _t.data);

  if is_tree_owner(_tree_id) or my_share_role(_tree_id) is not null then
    return to_jsonb(_t) || jsonb_build_object('data', _merged);
  end if;

  if _t.visibility = 'public' then
    return to_jsonb(_t) || jsonb_build_object('data', redact_tree_data(_merged));
  end if;

  raise exception 'you do not have access to this tree';
end;
$$;

revoke execute on function public.get_tree_for_viewer(uuid) from anon, public;
grant  execute on function public.get_tree_for_viewer(uuid) to authenticated;


/* ---------- Hook the filter into the save path ----------
   Same function as add-collaboration.sql, with one line added: ops are
   filtered before they are applied. Re-running add-collaboration.sql after
   this would undo it, so run this file last. */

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

  if is_tree_owner(_tree_id) then
    _role := 'owner';
  else
    _role := my_share_role(_tree_id);
  end if;
  if _role is null or _role not in ('owner', 'editor') then
    raise exception 'you do not have permission to edit this tree';
  end if;

  -- a claimed person's own details are theirs; drop any edit to them
  _ops := strip_profile_owned_ops(_tree_id, _ops);

  select data, version, name into _data, _ver, _nm
  from trees where id = _tree_id for update;
  if not found then
    raise exception 'tree not found';
  end if;

  if (_ops is null or jsonb_array_length(_ops) = 0)
     and (_name is null or _name = _nm) then
    return jsonb_build_object('version', _ver, 'data', apply_profiles(_tree_id, _data), 'name', _nm);
  end if;

  _data := _apply_ops(_data, _ops);
  _new  := _ver + 1;

  select email into _email from auth.users where id = _uid;

  update trees
     set data = _data,
         version = _new,
         name = coalesce(_name, name),
         updated_at = now()
   where id = _tree_id;

  -- coalesce rapid edits by the same author into one revision (2 minutes)
  select * into _last from tree_revisions
   where tree_id = _tree_id order by version desc limit 1;

  if _last.id is not null and _last.author_id = _uid
     and _last.created_at > now() - interval '2 minutes'
     and _last.snapshot is null then
    update tree_revisions
       set ops = _last.ops || _ops, version = _new, created_at = now()
     where id = _last.id;
  else
    -- every 25th revision carries a full snapshot, to bound replay cost
    if (_new % 25) = 0 then _snap := _data; else _snap := null; end if;
    insert into tree_revisions (tree_id, version, author_id, author_email, ops, snapshot)
    values (_tree_id, _new, _uid, _email, _ops, _snap);
  end if;

  -- hand back the merged view, so the client sees profile values immediately
  return jsonb_build_object('version', _new, 'data', apply_profiles(_tree_id, _data), 'name', coalesce(_name, _nm));
end;
$$;

revoke execute on function public.apply_tree_ops(uuid, jsonb, text) from anon, public;
grant  execute on function public.apply_tree_ops(uuid, jsonb, text) to authenticated;
