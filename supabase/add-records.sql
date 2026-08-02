-- ============================================================================
-- Private storage for documents and records.
-- Run once in the Supabase SQL Editor, after add-collaboration.sql.
--
-- Unlike the "photos" bucket, this one is PRIVATE. Birth certificates, census
-- pages and legal documents carry far more sensitive detail than a family
-- snapshot, and a public bucket means anyone holding the URL can read the file
-- forever. Here the app mints a short-lived signed URL only when someone with
-- access actually opens a record.
--
-- Files are stored at:  <tree_id>/<person_id>/record-<record_id>.<ext>
-- so the first path segment tells us which tree a file belongs to, and the
-- policies below reuse the same permission helpers as the trees table.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'records', 'records', false,
  10485760,  -- 10 MB per file
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;


/* The tree id is the first folder in the path. */
create or replace function public._record_tree_id(_name text)
returns uuid language plpgsql immutable as $$
declare
  _first text := (storage.foldername(_name))[1];
begin
  return _first::uuid;
exception when others then
  return null;   -- malformed path: policies below will simply deny
end;
$$;


/* Anyone who can read the tree can read its records. */
drop policy if exists "read records of accessible trees" on storage.objects;
create policy "read records of accessible trees"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'records'
    and _record_tree_id(name) is not null
    and (is_tree_owner(_record_tree_id(name)) or my_share_role(_record_tree_id(name)) is not null)
  );

/* Only owners and editors can attach, replace, or remove records. */
drop policy if exists "add records to editable trees" on storage.objects;
create policy "add records to editable trees"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'records'
    and _record_tree_id(name) is not null
    and (is_tree_owner(_record_tree_id(name)) or my_share_role(_record_tree_id(name)) = 'editor')
  );

drop policy if exists "update records on editable trees" on storage.objects;
create policy "update records on editable trees"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'records'
    and _record_tree_id(name) is not null
    and (is_tree_owner(_record_tree_id(name)) or my_share_role(_record_tree_id(name)) = 'editor')
  );

drop policy if exists "delete records on editable trees" on storage.objects;
create policy "delete records on editable trees"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'records'
    and _record_tree_id(name) is not null
    and (is_tree_owner(_record_tree_id(name)) or my_share_role(_record_tree_id(name)) = 'editor')
  );
