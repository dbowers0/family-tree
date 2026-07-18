import { supabase } from "./supabase";

/* ---------- Trees ---------- */

export async function listTrees() {
  const { data, error } = await supabase
    .from("trees")
    .select("id, name, owner_id, updated_at, data")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getTree(id) {
  const { data, error } = await supabase.from("trees").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

export async function createTree(name, data) {
  const { data: row, error } = await supabase.from("trees").insert({ name, data }).select().single();
  if (error) throw error;
  return row;
}

export async function saveTree(id, name, data) {
  const { error } = await supabase
    .from("trees")
    .update({ name, data, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteTree(id) {
  const { error } = await supabase.from("trees").delete().eq("id", id);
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
  return data?.role ?? "viewer"; // RLS already proved they can read it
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
