-- Lets a signed-in user delete their own account from the Settings page.
-- Run once in the Supabase SQL Editor.
-- Deleting the auth user cascades: trees they own are deleted (owner_id
-- references auth.users ON DELETE CASCADE), and those trees' share rows
-- cascade too. Photos in storage are not auto-deleted (harmless orphans).

create or replace function public.delete_account()
returns void
language sql security definer
set search_path = public
as $$
  delete from auth.users where id = auth.uid();
$$;

revoke execute on function public.delete_account() from anon, public;
grant execute on function public.delete_account() to authenticated;
