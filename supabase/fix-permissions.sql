-- ============================================================================
-- Tighten permissions before the repo goes public.
-- Run once in the Supabase SQL Editor, after the other files. Safe to re-run.
--
-- Changes rules only. No trees, photos or accounts are modified.
--
-- 1. Photos: only people who can edit a tree may add, replace or delete its
--    photos, and only you may change your own profile photos.
-- 2. Trees: a tree's owner and its public/private setting can no longer be
--    changed by a direct table update.
-- 3. email_exists: signed-in users only.
-- ============================================================================

begin;

/* ---------- 1. Photos ----------
   Paths the app writes:
     <tree id>/<person id>.jpg
     <tree id>/<person id>/gallery-<photo id>.jpg
     profile/<user id>.jpg
     profile/<user id>/gallery-<photo id>.jpg
   Anything else is refused. */

create or replace function public.can_write_photo(_name text)
returns boolean
language plpgsql stable
set search_path = public
as $$
declare
  _first  text := split_part(_name, '/', 1);
  _second text := split_part(_name, '/', 2);
  _tree   uuid;
begin
  if auth.uid() is null then
    return false;
  end if;

  if _first = 'profile' then
    return _second = auth.uid()::text
        or _name = 'profile/' || auth.uid()::text || '.jpg';
  end if;

  begin
    _tree := _first::uuid;
  exception when others then
    return false;   -- not a tree id
  end;

  return coalesce(
    is_tree_owner(_tree) or my_share_role(_tree) = 'editor',
    false
  );
end;
$$;

revoke execute on function public.can_write_photo(text) from anon, public;
grant  execute on function public.can_write_photo(text) to authenticated;

drop policy if exists "photos: public read"          on storage.objects;
drop policy if exists "photos: authenticated upload" on storage.objects;
drop policy if exists "photos: authenticated update" on storage.objects;
drop policy if exists "photos: authenticated delete" on storage.objects;
drop policy if exists "photos: editors read"         on storage.objects;
drop policy if exists "photos: editors upload"       on storage.objects;
drop policy if exists "photos: editors update"       on storage.objects;
drop policy if exists "photos: editors delete"       on storage.objects;

/* The bucket stays public, so existing photo links keep working. This policy
   only covers listing files, and replacing a photo needs it too. */
create policy "photos: editors read"
  on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.can_write_photo(name));

create policy "photos: editors upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.can_write_photo(name));

create policy "photos: editors update"
  on storage.objects for update to authenticated
  using      (bucket_id = 'photos' and public.can_write_photo(name))
  with check (bucket_id = 'photos' and public.can_write_photo(name));

create policy "photos: editors delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.can_write_photo(name));


/* ---------- 2. Trees ----------
   "trees: shared edit" lets an editor update the row, and a policy can't limit
   which columns. Column grants can. Visibility still changes through
   set_tree_visibility(), which checks for the owner. */

revoke update on public.trees from anon, authenticated;
grant  update (name, data, updated_at) on public.trees to authenticated;


/* ---------- 3. Email lookup ---------- */

revoke execute on function public.email_exists(text) from anon, public;
grant  execute on function public.email_exists(text) to authenticated;

commit;
