-- Adds a helper the sign-in screen uses to tell "no account with that email"
-- apart from "wrong password". Run once in the Supabase SQL Editor.
-- Note: this intentionally allows checking whether an email is registered,
-- which is a fine tradeoff for a private family app.

create or replace function public.email_exists(_email text)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (select 1 from auth.users where lower(email) = lower(_email));
$$;

grant execute on function public.email_exists(text) to anon, authenticated;
