-- ============================================================================
-- Server-side redaction for public trees.
-- Run once in the Supabase SQL Editor, after add-public-trees.sql.
--
-- Hiding sections in the browser isn't privacy: the full tree JSON still
-- travelled to the visitor and was readable in devtools. This moves the cut
-- into the database, so the private fields never leave it.
--
-- Public visitors get: names, dates, places, occupation, bio, relationships.
-- Stripped before sending: social handles, scrapbook albums, documents,
-- custom timeline events.
--
-- Also tightens the SELECT policy: public trees are no longer directly
-- selectable, which additionally stops every stranger's public tree from
-- appearing in your "my trees" list. They're found through search instead.
-- ============================================================================

/* ---------- Members only may read the raw row ---------- */

drop policy if exists "read trees" on public.trees;
create policy "read trees"
  on public.trees for select
  to authenticated
  using (owner_id = auth.uid() or my_share_role(id) is not null);


/* ---------- What a public visitor is allowed to see ---------- */

create or replace function public.redact_tree_data(_data jsonb)
returns jsonb
language sql immutable
as $$
  select jsonb_build_object(
    -- relationships are the point of a public tree; they carry no personal detail
    'unions', coalesce(_data -> 'unions', '[]'::jsonb),
    'people', coalesce((
      select jsonb_object_agg(
        k,
        v - 'socials'   -- Instagram / Facebook handles
          - 'gallery'   -- scrapbook albums and their photo URLs
          - 'records'   -- document metadata (files are already members-only)
          - 'events'    -- custom timeline moments
      )
      from jsonb_each(coalesce(_data -> 'people', '{}'::jsonb)) as t(k, v)
    ), '{}'::jsonb)
  );
$$;


/* ---------- The only way to open a tree ----------
   Members get the row untouched. Signed-in strangers get the redacted form
   of a public tree. Everyone else is refused. */

create or replace function public.get_tree_for_viewer(_tree_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  _t record;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;

  select * into _t from trees where id = _tree_id;
  if not found then
    raise exception 'tree not found';
  end if;

  if is_tree_owner(_tree_id) or my_share_role(_tree_id) is not null then
    return to_jsonb(_t);
  end if;

  if _t.visibility = 'public' then
    return to_jsonb(_t) || jsonb_build_object('data', redact_tree_data(_t.data));
  end if;

  raise exception 'you do not have access to this tree';
end;
$$;

revoke execute on function public.get_tree_for_viewer(uuid) from anon, public;
grant  execute on function public.get_tree_for_viewer(uuid) to authenticated;
