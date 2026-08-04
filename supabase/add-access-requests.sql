-- ============================================================================
-- Asking the owner for access to a tree.
-- Run once, after add-public-trees.sql.
--
-- Until now the only route in was for the owner to think of you first: they
-- had to know your email and add it. Someone who finds their family in a
-- public tree, or follows a link to a private one, had no way to say "that's
-- my family, can I see it?" other than out-of-band.
--
-- A request is a message, not a grant. Nothing changes until the owner
-- approves, and approving is what writes the share row — so the ordinary
-- sharing path stays the single way access is actually given.
-- ============================================================================

create table if not exists public.access_requests (
  id              uuid primary key default gen_random_uuid(),
  tree_id         uuid not null references public.trees(id) on delete cascade,
  requester_id    uuid not null references auth.users(id) on delete cascade,
  requester_email text not null,
  role_wanted     text not null check (role_wanted in ('viewer', 'editor')),
  message         text not null default '' check (char_length(message) <= 500),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at      timestamptz not null default now(),
  decided_at      timestamptz,
  decided_by      uuid references auth.users(id) on delete set null
);

-- one open request per person per tree; decided ones are kept as history
create unique index if not exists access_requests_one_pending
  on public.access_requests (tree_id, requester_id) where status = 'pending';

create index if not exists access_requests_by_tree
  on public.access_requests (tree_id, status, created_at desc);

alter table public.access_requests enable row level security;

/* You see your own requests; an owner sees every request for their trees. */
drop policy if exists "requests: mine or my trees" on public.access_requests;
create policy "requests: mine or my trees"
  on public.access_requests for select to authenticated
  using (requester_id = auth.uid() or is_tree_owner(tree_id));

/* Anyone signed in may ask, as themselves, for a tree they are not already in.
   The email comes from the JWT rather than the payload, so a request can't be
   filed on someone else's behalf. */
drop policy if exists "requests: ask as yourself" on public.access_requests;
create policy "requests: ask as yourself"
  on public.access_requests for insert to authenticated
  with check (
    requester_id = auth.uid()
    and lower(requester_email) = lower(auth.jwt() ->> 'email')
    and not is_tree_owner(tree_id)
    and my_share_role(tree_id) is null
  );

/* Withdraw your own; an owner can clear anything on their tree. */
drop policy if exists "requests: withdraw or dismiss" on public.access_requests;
create policy "requests: withdraw or dismiss"
  on public.access_requests for delete to authenticated
  using (requester_id = auth.uid() or is_tree_owner(tree_id));

revoke all on public.access_requests from anon;


/* ---------- Deciding ----------
   Approving grants the share and closes the request together. Doing it in one
   function means the two can't drift apart — a request marked approved with
   no share behind it would be the worst possible outcome for someone waiting.

   The granted role is passed in, so an owner can approve a request for edit
   access as read-only instead of having to refuse it outright. */

create or replace function public.decide_access_request(
  _request_id uuid,
  _approve    boolean,
  _role       text default null
) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  _r record;
  _grant text;
begin
  select * into _r from access_requests where id = _request_id;
  if not found then
    raise exception 'request not found';
  end if;
  if not is_tree_owner(_r.tree_id) then
    raise exception 'only the tree owner can decide this request';
  end if;
  if _r.status <> 'pending' then
    raise exception 'this request has already been decided';
  end if;

  if _approve then
    _grant := coalesce(_role, _r.role_wanted);
    if _grant not in ('viewer', 'editor') then
      raise exception 'role must be viewer or editor';
    end if;
    insert into tree_shares (tree_id, email, role)
    values (_r.tree_id, lower(_r.requester_email), _grant)
    on conflict (tree_id, email) do update set role = excluded.role;
  end if;

  update access_requests
     set status = case when _approve then 'approved' else 'denied' end,
         decided_at = now(),
         decided_by = auth.uid()
   where id = _request_id;
end;
$$;

revoke execute on function public.decide_access_request(uuid, boolean, text) from anon, public;
grant  execute on function public.decide_access_request(uuid, boolean, text) to authenticated;


/* How many are waiting, for the badge on the trees list. Security definer so
   one call covers every tree the caller owns without leaking anything else. */
create or replace function public.my_pending_request_counts()
returns table (tree_id uuid, pending bigint)
language sql stable security definer
set search_path = public
as $$
  select r.tree_id, count(*)
  from access_requests r
  join trees t on t.id = r.tree_id
  where t.owner_id = auth.uid() and r.status = 'pending'
  group by r.tree_id;
$$;

revoke execute on function public.my_pending_request_counts() from anon, public;
grant  execute on function public.my_pending_request_counts() to authenticated;
