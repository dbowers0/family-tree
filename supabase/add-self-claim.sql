-- ============================================================================
-- Let members link themselves to a node.
-- Run once, after add-claims.sql.
--
-- Assigning someone else's email is an assertion about a third party, and
-- stays with the tree owner. Claiming yourself is only an assertion about
-- yourself, so anyone the tree has been shared with can do it — including a
-- viewer, which is the common case: you find yourself in a relative's tree
-- and want your own details to be the ones it shows.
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

/* Any member may link a node to their OWN email, and unlink it again.
   The email check is against the JWT, not a column the client supplies, so
   this can't be used to claim on someone else's behalf. */
drop policy if exists "claims: members claim themselves" on public.person_claims;
create policy "claims: members claim themselves"
  on public.person_claims for all to authenticated
  using (
    (is_tree_owner(tree_id) or my_share_role(tree_id) is not null)
    and lower(email) = lower(auth.jwt() ->> 'email')
  )
  with check (
    (is_tree_owner(tree_id) or my_share_role(tree_id) is not null)
    and lower(email) = lower(auth.jwt() ->> 'email')
  );
