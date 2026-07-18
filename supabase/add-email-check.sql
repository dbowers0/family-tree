-- Helper used by the Share modal to tell the owner whether the person they're
-- sharing with has created an account yet. Run once in the Supabase SQL Editor.
-- Only signed-in users can call it (not anonymous visitors), so it does not
-- enable anonymous email enumeration. Safe to re-run.

create or replace function public.email_exists(_email text)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (select 1 from auth.users where lower(email) = lower(_email));
$$;

revoke execute on function public.email_exists(text) from anon, public;
grant execute on function public.email_exists(text) to authenticated;
