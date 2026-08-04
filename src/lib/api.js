import { supabase } from "./supabase";

/* ---------- Trees ---------- */

export async function listTrees() {
  const { data, error } = await supabase
    .from("trees")
    .select("id, name, owner_id, updated_at, data, visibility")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/* ---------- Public trees ---------- */

/* Owner-only; enforced server-side, not by hiding the button. */
export async function setTreeVisibility(treeId, visibility) {
  const { data, error } = await supabase.rpc("set_tree_visibility", {
    _tree_id: treeId,
    _visibility: visibility,
  });
  if (error) throw error;
  return data;
}

/* Directory of public trees, summarised by surnames / places / era.
   sort: "updated" | "largest" | "newest". */
export async function browsePublicTrees({ query = "", sort = "updated", limit = 24, offset = 0 } = {}) {
  const { data, error } = await supabase.rpc("browse_public_trees", {
    _query: query || null,
    _sort: sort,
    _limit: limit,
    _offset: offset,
  });
  if (error) throw error;
  return data ?? [];
}

/* ---------- Cross-tree suggestions ---------- */

/* Which public trees plausibly overlap with mine? probes: [{last, year}] */
/* _exclude was added later. Vercel deploys the moment code is pushed, so for
   the minutes before the matching SQL is re-run the old two-argument function
   is all that exists — fall back to it rather than breaking the feature, and
   drop the caller's own tree client-side in that case. */
export async function findCandidateTrees(probes, limit = 5, excludeTreeId = null) {
  const { data, error } = await supabase.rpc("find_candidate_trees", {
    _probes: probes,
    _limit: limit,
    _exclude: excludeTreeId,
  });
  if (!error) return data ?? [];
  if (error.code !== "PGRST202") throw error;   // not "no such function"

  const { data: old, error: oldErr } = await supabase.rpc("find_candidate_trees", {
    _probes: probes,
    _limit: limit,
  });
  if (oldErr) throw oldErr;
  return (old ?? []).filter((c) => c.tree_id !== excludeTreeId);
}

export async function listSuggestionFeedback(treeId) {
  const { data, error } = await supabase
    .from("suggestion_feedback")
    .select("person_id, source_tree_id, source_person_id, kind, status")
    .eq("tree_id", treeId);
  if (error) throw error;
  return data ?? [];
}

export async function recordSuggestionFeedback(treeId, s, status) {
  const { error } = await supabase.from("suggestion_feedback").upsert({
    tree_id: treeId,
    person_id: s.anchorId,
    source_tree_id: s.sourceTreeId,
    source_person_id: s.subjectPersonId,
    kind: s.kind,
    status,
  });
  if (error) throw error;
}

/* Search people across every public tree. */
export async function searchPublicPeople(query, limit = 40) {
  const { data, error } = await supabase.rpc("search_public_people", {
    _query: query,
    _limit: limit,
  });
  if (error) throw error;
  return data ?? [];
}

/* Goes through a function rather than selecting the row directly: members get
   the tree untouched, while a signed-in stranger opening a *public* tree gets
   a copy with socials, scrapbook, records and timeline events stripped out
   server-side. Hiding those in the browser wouldn't be privacy — the data
   would still be sitting in the response. */
export async function getTree(id) {
  const { data, error } = await supabase.rpc("get_tree_for_viewer", { _tree_id: id });
  if (error) throw error;
  return data;
}

export async function createTree(name, data) {
  const { data: row, error } = await supabase.from("trees").insert({ name, data }).select().single();
  if (error) throw error;
  return row;
}

/* Blind whole-tree overwrite. Only safe where nobody else can be editing —
   currently unused by the tree editor, which goes through applyTreeOps. */
export async function saveTree(id, name, data) {
  const { error } = await supabase
    .from("trees")
    .update({ name, data, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

/* Rename only — never touches `data`, so it can't clobber a live editor. */
export async function renameTree(id, name) {
  const { error } = await supabase
    .from("trees")
    .update({ name, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

/* ---------- Collaborative save ----------
   Sends what changed rather than the whole tree. The server applies the ops
   to current state under a row lock and returns the merged result, so a
   concurrent editor's work is picked up rather than overwritten.
   Returns { version, data, name }. */
export async function applyTreeOps(treeId, ops, name = null) {
  const { data, error } = await supabase.rpc("apply_tree_ops", {
    _tree_id: treeId,
    _ops: ops,
    _name: name,
  });
  if (error) throw error;
  return data;
}

/* ---------- History ---------- */

export async function listRevisions(treeId, limit = 100) {
  const { data, error } = await supabase
    .from("tree_revisions")
    .select("id, version, author_id, author_email, ops, created_at")
    .eq("tree_id", treeId)
    .order("version", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

/* Non-destructive: writes the old state as a new revision, so a restore can
   itself be undone by restoring the version before it. */
export async function restoreRevision(treeId, version) {
  const { data, error } = await supabase.rpc("restore_tree_revision", {
    _tree_id: treeId,
    _version: version,
  });
  if (error) throw error;
  return data;
}

/* Only the owner may delete a tree — enforced by RLS, which grants editors
   `update` but never `delete`. The catch is that RLS refuses by matching no
   rows rather than by erroring, so a non-owner's delete returns success
   having removed nothing. Ask for the count and treat zero as the refusal it
   actually is, instead of navigating away as though it worked. */
export async function deleteTree(id) {
  const { error, count } = await supabase
    .from("trees").delete({ count: "exact" }).eq("id", id);
  if (error) throw error;
  if (!count) throw new Error("Only the person who created this tree can delete it.");
}

/* ---------- My profile ----------
   The one place a living person's own details are stored. Trees that have
   linked a node to this email show these values; the merge happens
   server-side in get_tree_for_viewer, so there are no copies to drift. */

/* Every column the profile page edits. A field missing here loads as blank
   and the next save writes that blank back — so this list has to stay in step
   with the form, not merely with the table. */
const PROFILE_COLS =
  "user_id, email, first_name, middle_name, last_name, gender, birth_date, birth_place, occupation, bio, photo, socials, gallery, records, events";

export async function getMyProfile(user) {
  const { data, error } = await supabase
    .from("profiles").select(PROFILE_COLS).eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveMyProfile(user, fields) {
  const { error } = await supabase.from("profiles").upsert({
    user_id: user.id,
    email: (user.email || "").toLowerCase(),
    updated_at: new Date().toISOString(),
    ...fields,
  });
  if (error) throw error;
}

/* Profile photos live under the account, not a tree — the same image is
   shown by every tree that links to this person. */
export async function uploadProfilePhoto(user, blob) {
  const path = `profile/${user.id}.jpg`;
  const { error } = await supabase.storage.from("photos").upload(path, blob, {
    upsert: true, contentType: "image/jpeg", cacheControl: "3600",
  });
  if (error) throw error;
  const { data } = supabase.storage.from("photos").getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}

/* Documents under the account rather than a tree, so the same birth
   certificate isn't uploaded once per family tree that mentions you. */
export async function uploadProfileRecord(user, recordId, file) {
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `profile/${user.id}/record-${recordId}.${ext}`;
  const { error } = await supabase.storage.from("records").upload(path, file, {
    upsert: true, contentType: file.type || "application/octet-stream",
  });
  if (error) throw error;
  return path;
}

export async function uploadProfileGalleryPhoto(user, photoId, blob) {
  const path = `profile/${user.id}/gallery-${photoId}.jpg`;
  const { error } = await supabase.storage.from("photos").upload(path, blob, {
    upsert: true, contentType: "image/jpeg", cacheControl: "31536000",
  });
  if (error) throw error;
  const { data } = supabase.storage.from("photos").getPublicUrl(path);
  return data.publicUrl;
}

/* ---------- Person claims ----------
   Who a node actually is. Members can see the links; only the owner sets
   them. Emails live here rather than in the tree blob precisely so a public
   tree can never expose them. */

export async function listClaims(treeId) {
  const { data, error } = await supabase
    .from("person_claims")
    .select("person_id, email, created_at")
    .eq("tree_id", treeId);
  if (error) throw error;
  return data ?? [];
}

export async function setClaim(treeId, personId, email) {
  const { error } = await supabase.from("person_claims").upsert({
    tree_id: treeId,
    person_id: personId,
    email: email.trim().toLowerCase(),
    assigned_by: (await supabase.auth.getUser()).data.user?.id ?? null,
  });
  if (error) throw error;
}

export async function removeClaim(treeId, personId) {
  const { error } = await supabase
    .from("person_claims").delete().eq("tree_id", treeId).eq("person_id", personId);
  if (error) throw error;
}

/* ---------- Access requests ----------
   Asking the owner to be let in. A request grants nothing on its own; the
   approval is what writes the share row, server-side. */

export async function requestAccess(treeId, role, message, user) {
  const { data, error } = await supabase.from("access_requests").insert({
    tree_id: treeId,
    requester_id: user.id,
    requester_email: (user.email || "").toLowerCase(),
    role_wanted: role,
    message,
  }).select().single();
  if (error) throw error;
  return data;
}

/* Your own request for one tree, if any — so the button can say "requested". */
export async function myAccessRequest(treeId, user) {
  const { data, error } = await supabase
    .from("access_requests")
    .select("id, role_wanted, status, created_at")
    .eq("tree_id", treeId).eq("requester_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1).maybeSingle();
  if (error) throw error;
  return data;
}

export async function listAccessRequests(treeId) {
  const { data, error } = await supabase
    .from("access_requests")
    .select("id, requester_email, role_wanted, message, status, created_at")
    .eq("tree_id", treeId).eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/* role lets an owner approve an edit request as read-only rather than refuse. */
export async function decideAccessRequest(id, approve, role = null) {
  const { error } = await supabase.rpc("decide_access_request", {
    _request_id: id, _approve: approve, _role: role,
  });
  if (error) throw error;
}

export async function pendingRequestCounts() {
  const { data, error } = await supabase.rpc("my_pending_request_counts");
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r) => [r.tree_id, Number(r.pending)]));
}

/* ---------- Album comments ----------
   Scoped to a tree, so a profile-owned album shown in several trees keeps a
   separate conversation in each. See add-album-comments.sql for why. */

export async function listAlbumComments(treeId, personId, albumId) {
  const { data, error } = await supabase
    .from("album_comments")
    .select("id, body, author_id, author_email, created_at")
    .eq("tree_id", treeId).eq("person_id", personId).eq("album_id", albumId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function addAlbumComment(treeId, personId, albumId, body, user) {
  const { data, error } = await supabase.from("album_comments").insert({
    tree_id: treeId, person_id: personId, album_id: albumId, body,
    author_id: user.id, author_email: user.email,
  }).select().single();
  if (error) throw error;
  return data;
}

export async function deleteAlbumComment(id) {
  const { error } = await supabase.from("album_comments").delete().eq("id", id);
  if (error) throw error;
}

/* ---------- Family threads ----------
   Members only — viewer is enough, public visitors get nothing. Enforced by
   RLS; the UI hiding the entry point is a courtesy, not the security. */

export async function listThreads(treeId) {
  const { data, error } = await supabase
    .from("tree_threads")
    .select("id, title, body, author_email, created_at, last_post_at, reply_count")
    .eq("tree_id", treeId)
    .order("last_post_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createThread(treeId, title, body, user) {
  const { data, error } = await supabase
    .from("tree_threads")
    .insert({ tree_id: treeId, title, body, author_id: user.id, author_email: user.email })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listThreadPosts(threadId) {
  const { data, error } = await supabase
    .from("tree_thread_posts")
    .select("id, body, author_id, author_email, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function addThreadPost(treeId, threadId, body, user) {
  const { data, error } = await supabase
    .from("tree_thread_posts")
    .insert({ tree_id: treeId, thread_id: threadId, body, author_id: user.id, author_email: user.email })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteThread(threadId) {
  const { error } = await supabase.from("tree_threads").delete().eq("id", threadId);
  if (error) throw error;
}

export async function deleteThreadPost(postId) {
  const { error } = await supabase.from("tree_thread_posts").delete().eq("id", postId);
  if (error) throw error;
}

/* ---------- Sharing ---------- */

export async function listShares(treeId) {
  const { data, error } = await supabase.from("tree_shares").select("*").eq("tree_id", treeId);
  if (error) throw error;
  return data ?? [];
}

export async function addShare(treeId, email, role) {
  const { error } = await supabase
    .from("tree_shares")
    .upsert({ tree_id: treeId, email: email.trim().toLowerCase(), role });
  if (error) throw error;
}

export async function removeShare(treeId, email) {
  const { error } = await supabase.from("tree_shares").delete().eq("tree_id", treeId).eq("email", email);
  if (error) throw error;
}

/* Role of the current user for a tree: 'owner' | 'editor' | 'viewer' */
export async function myRole(tree, user) {
  if (tree.owner_id === user.id) return "owner";
  const { data } = await supabase
    .from("tree_shares")
    .select("role")
    .eq("tree_id", tree.id)
    .eq("email", (user.email || "").toLowerCase())
    .maybeSingle();
  // RLS already proved they can read it — either via a share row, or because
  // the tree is public. "public" callers get no documents and no history.
  return data?.role ?? (tree.visibility === "public" ? "public" : "viewer");
}

/* ---------- Photos ---------- */

export async function uploadPhoto(treeId, personId, blob) {
  const path = `${treeId}/${personId}.jpg`;
  const { error } = await supabase.storage.from("photos").upload(path, blob, {
    upsert: true,
    contentType: "image/jpeg",
    cacheControl: "3600",
  });
  if (error) throw error;
  const { data } = supabase.storage.from("photos").getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`; // cache-bust after replacements
}

/* ---------- Documents & records ----------
   Kept in a private bucket, unlike photos: a birth certificate or census page
   carries far more sensitive detail than a family snapshot. Reads go through
   short-lived signed URLs rather than a public link. */

export async function uploadRecord(treeId, personId, recordId, file) {
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${treeId}/${personId}/record-${recordId}.${ext}`;
  const { error } = await supabase.storage.from("records").upload(path, file, {
    upsert: true,
    contentType: file.type || "application/octet-stream",
  });
  if (error) throw error;
  return path;
}

/* Signed link, valid for an hour — generated only when someone opens a record. */
export async function recordUrl(path, expiresIn = 3600) {
  const { data, error } = await supabase.storage.from("records").createSignedUrl(path, expiresIn);
  if (error) throw error;
  return data.signedUrl;
}

export async function uploadGalleryPhoto(treeId, personId, photoId, blob) {
  const path = `${treeId}/${personId}/gallery-${photoId}.jpg`;
  const { error } = await supabase.storage.from("photos").upload(path, blob, {
    upsert: true,
    contentType: "image/jpeg",
    cacheControl: "31536000", // gallery photos never change once uploaded
  });
  if (error) throw error;
  const { data } = supabase.storage.from("photos").getPublicUrl(path);
  return data.publicUrl;
}
