-- ============================================================================
-- Scrapbook and documents on the central profile.
-- Run once, after add-profiles.sql and add-records.sql.
--
-- The point is storage, as much as tidiness. A photo of you that five
-- relatives each uploaded to their own tree is five copies of the same
-- bytes, five things to update, and five that go stale. Stored once under
-- your account, every tree that links to you shows the same file.
--
-- Documents follow the same rule as everything else profile-owned: yours to
-- keep, but only visible to people a tree has actually been shared with.
-- ============================================================================

alter table public.profiles
  add column if not exists records jsonb not null default '[]'::jsonb;


/* ---------- Overlay: add records alongside the existing fields ---------- */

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
            'gallery',    case when p.gallery = '[]'::jsonb then null else p.gallery end,
            'records',    case when p.records = '[]'::jsonb then null else p.records end
          ))
        end
      ), '{}'::jsonb)
      from jsonb_each(coalesce(_data -> 'people', '{}'::jsonb)) as t(k, v)
      left join person_claims pc on pc.tree_id = _tree_id and pc.person_id = t.k
      left join profiles p on lower(p.email) = lower(pc.email)
    ), true)
  end;
$$;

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
             'occupation','bio','photo','socials','gallery','records']
  else array[]::text[] end;
$$;

/* Record ops on a claimed node are dropped too — same reasoning as the
   scrapbook: the file lives under the person's account, so a tree editing
   the list would be editing something it doesn't own. */
create or replace function public.strip_profile_owned_ops(_tree_id uuid, _ops jsonb)
returns jsonb
language sql stable
as $$
  select coalesce(jsonb_agg(op order by ord), '[]'::jsonb)
  from (
    select case
      when op ->> 't' in ('person.set', 'person.album.add', 'person.album.set',
                          'person.album.del', 'person.photo.add', 'person.photo.del',
                          'person.record.add', 'person.record.set', 'person.record.del')
       and cardinality(profile_owned_fields(_tree_id, op ->> 'id')) > 0
      then case
        when op ->> 't' <> 'person.set' then null          -- media ops: drop outright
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


/* ---------- Storage for profile-owned documents ----------
   Paths are `profile/<user_id>/record-<id>.<ext>`. Writes: only you.
   Reads: you, plus anyone who shares a tree where a node is linked to your
   email — the same people who can already see the documents section. */

create or replace function public._profile_record_owner(_name text)
returns uuid
language sql immutable
as $$
  select case when split_part(_name, '/', 1) = 'profile'
              then nullif(split_part(_name, '/', 2), '')::uuid end;
$$;

create or replace function public.shares_a_tree_with(_owner uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from person_claims pc
    join profiles p on lower(p.email) = lower(pc.email)
    where p.user_id = _owner
      and (is_tree_owner(pc.tree_id) or my_share_role(pc.tree_id) is not null)
  );
$$;

drop policy if exists "read profile records" on storage.objects;
create policy "read profile records"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'records'
    and _profile_record_owner(name) is not null
    and (_profile_record_owner(name) = auth.uid()
         or shares_a_tree_with(_profile_record_owner(name)))
  );

drop policy if exists "write own profile records" on storage.objects;
create policy "write own profile records"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'records' and _profile_record_owner(name) = auth.uid());

drop policy if exists "update own profile records" on storage.objects;
create policy "update own profile records"
  on storage.objects for update to authenticated
  using (bucket_id = 'records' and _profile_record_owner(name) = auth.uid());

drop policy if exists "delete own profile records" on storage.objects;
create policy "delete own profile records"
  on storage.objects for delete to authenticated
  using (bucket_id = 'records' and _profile_record_owner(name) = auth.uid());


-- ---------------------------------------------------------------------------
-- Timeline on the profile too.
-- Your own milestones — graduations, moves, new jobs — are yours to keep, and
-- were being re-entered in every tree that included you. The tree still
-- derives births, marriages and children from its own relationships; only the
-- events a person adds by hand come from the profile.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists events jsonb not null default '[]'::jsonb;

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
            'socials',    case when p.socials = '{}'::jsonb then null else p.socials end,
            'gallery',    case when p.gallery = '[]'::jsonb then null else p.gallery end,
            'records',    case when p.records = '[]'::jsonb then null else p.records end,
            'events',     case when p.events  = '[]'::jsonb then null else p.events  end
          ))
        end
      ), '{}'::jsonb)
      from jsonb_each(coalesce(_data -> 'people', '{}'::jsonb)) as t(k, v)
      left join person_claims pc on pc.tree_id = _tree_id and pc.person_id = t.k
      left join profiles p on lower(p.email) = lower(pc.email)
    ), true)
  end;
$$;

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
             'occupation','bio','photo','socials','gallery','records','events']
  else array[]::text[] end;
$$;

create or replace function public.strip_profile_owned_ops(_tree_id uuid, _ops jsonb)
returns jsonb
language sql stable
as $$
  select coalesce(jsonb_agg(op order by ord), '[]'::jsonb)
  from (
    select case
      when op ->> 't' in ('person.set', 'person.album.add', 'person.album.set',
                          'person.album.del', 'person.photo.add', 'person.photo.del',
                          'person.record.add', 'person.record.set', 'person.record.del',
                          'person.event.add', 'person.event.set', 'person.event.del')
       and cardinality(profile_owned_fields(_tree_id, op ->> 'id')) > 0
      then case
        when op ->> 't' <> 'person.set' then null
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
