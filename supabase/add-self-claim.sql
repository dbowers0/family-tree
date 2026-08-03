-- ============================================================================
-- Let editors link themselves to a node.
-- Run once, after add-claims.sql.
--
-- Assigning someone else's email is an assertion about a third party, and
-- stays with the tree owner. Claiming yourself is only an assertion about
-- yourself — but it still changes what the tree shows, so it follows the same
-- line as every other change: edit access. Someone trusted to edit the tree
-- is trusted to say which person in it is them.
--
-- Viewers are deliberately excluded. Read access is often handed out widely,
-- and a claim rewrites a node's details from the claimer's profile — that is
-- an edit, whoever it is about.
--
-- The owner keeps final say either way: they can unlink anything, including
-- a claim someone made on themselves.
-- ============================================================================

drop policy if exists "claims: owner writes" on public.person_claims;

/* The owner may link any node to any email. */
drop policy if exists "claims: owner writes any" on public.person_claims;
create policy "claims: owner writes any"
  on public.person_claims for all to authenticated
  using (is_tree_owner(tree_id))
  with check (is_tree_owner(tree_id));

/* An editor may link a node to their OWN email, and unlink it again.
   The email check is against the JWT, not a column the client supplies, so
   this can't be used to claim on someone else's behalf. */
drop policy if exists "claims: members claim themselves" on public.person_claims;
drop policy if exists "claims: editors claim themselves" on public.person_claims;
create policy "claims: editors claim themselves"
  on public.person_claims for all to authenticated
  using (
    my_share_role(tree_id) = 'editor'
    and lower(email) = lower(auth.jwt() ->> 'email')
  )
  with check (
    my_share_role(tree_id) = 'editor'
    and lower(email) = lower(auth.jwt() ->> 'email')
  );
