import { useState, useRef } from "react";
import { ImagePlus, Trash2, X, Plus } from "lucide-react";
import * as api from "../lib/api";
import { uid, downscalePhoto, MAX_SCRAPBOOK_PHOTOS } from "../lib/model";
import { TInput } from "./ui";

/* ================= Profile scrapbook =================
   Albums stored once under your account, shown by every tree you're linked
   in. Deliberately a plain editor rather than the tree's lightbox view: this
   is where you curate, not where anyone browses.

   Changes save on their own. Photos are already in storage by the time you
   see them, so making you press Save afterwards would mean the file and the
   list could disagree if you wandered off.
==================================================== */

export default function ProfileScrapbook({ user, albums, onChange }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [target, setTarget] = useState(null);   // album id being added to, or "new"
  const fileRef = useRef();

  const count = albums.reduce((n, a) => n + (a.photos?.length ?? 0), 0);
  const remaining = MAX_SCRAPBOOK_PHOTOS - count;

  const pick = (albumId) => { setTarget(albumId); setErr(""); fileRef.current.click(); };

  const onFiles = async (e) => {
    let files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!files.length) return;
    if (files.length > remaining) {
      setErr(`Only ${remaining} more photo${remaining === 1 ? "" : "s"} fit (limit ${MAX_SCRAPBOOK_PHOTOS}) — keeping the first ${remaining}.`);
      files = files.slice(0, Math.max(0, remaining));
    }
    if (!files.length) return;

    setBusy(true);
    try {
      const uploaded = [];
      for (const f of files) {
        const id = uid();
        const url = await api.uploadProfileGalleryPhoto(user, id, await downscalePhoto(f, 1200));
        uploaded.push({ id, url });
      }
      onChange(target === "new"
        ? [...albums, { id: uid(), title: "", date: "", photos: uploaded }]
        : albums.map((a) => a.id === target ? { ...a, photos: [...(a.photos ?? []), ...uploaded] } : a));
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };

  const setAlbum = (id, patch) => onChange(albums.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const dropAlbum = (id) => {
    if (!window.confirm("Delete this album and its photos?")) return;
    onChange(albums.filter((a) => a.id !== id));
  };
  const dropPhoto = (albumId, photoId) => {
    const album = albums.find((a) => a.id === albumId);
    const photos = (album.photos ?? []).filter((p) => p.id !== photoId);
    onChange(photos.length ? albums.map((a) => a.id === albumId ? { ...a, photos } : a)
                           : albums.filter((a) => a.id !== albumId));
  };

  return (
    <div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={onFiles} />
      {err && <p className="text-xs text-red-500 mb-2">{err}</p>}

      {albums.length === 0 ? (
        <button disabled={busy} onClick={() => pick("new")}
          className="w-full border-2 border-dashed border-gray-200 rounded-xl py-10 px-6 text-center hover:border-blue-300 hover:bg-blue-50 transition-colors disabled:opacity-50">
          <ImagePlus size={28} className="mx-auto text-gray-300 mb-2" />
          <p className="text-sm text-gray-500">{busy ? "Uploading…" : "Add photos to start an album"}</p>
        </button>
      ) : (
        <>
          {albums.map((a) => (
            <div key={a.id} className="border border-gray-200 rounded-xl p-3.5 mb-3">
              <div className="flex flex-wrap items-center gap-2 mb-2.5">
                <div className="flex-1 min-w-40">
                  <TInput value={a.title} placeholder="Album title" aria-label="Album title"
                    onChange={(e) => setAlbum(a.id, { title: e.target.value })} />
                </div>
                <div className="w-36">
                  <TInput type="date" value={a.date || ""} aria-label="Album date"
                    onChange={(e) => setAlbum(a.id, { date: e.target.value })} />
                </div>
                <button aria-label="Delete album" onClick={() => dropAlbum(a.id)}
                  className="p-2 text-gray-400 hover:text-red-600"><Trash2 size={15} /></button>
              </div>
              <div className="flex flex-wrap gap-2">
                {(a.photos ?? []).map((p) => (
                  <div key={p.id} className="relative group">
                    <img src={p.url} alt="" className="w-20 h-20 object-cover rounded-lg border border-gray-200" />
                    <button aria-label="Remove photo" onClick={() => dropPhoto(a.id, p.id)}
                      className="absolute -top-1.5 -right-1.5 bg-white border border-gray-300 rounded-full p-0.5 text-gray-500 hover:text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity">
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {remaining > 0 && (
                  <button disabled={busy} onClick={() => pick(a.id)} aria-label="Add photos to this album"
                    className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-200 text-gray-400 hover:border-blue-300 hover:bg-blue-50 flex items-center justify-center disabled:opacity-50">
                    <Plus size={18} />
                  </button>
                )}
              </div>
            </div>
          ))}
          {remaining > 0 && (
            <button disabled={busy} onClick={() => pick("new")}
              className="text-sm text-blue-600 hover:underline">
              {busy ? "Uploading…" : "New album"}
            </button>
          )}
        </>
      )}
      <p className="text-xs text-gray-500 mt-3">
        {count}/{MAX_SCRAPBOOK_PHOTOS} photos · stored once and shown by every tree you're linked in.
        Only people a tree has been shared with can see them.
      </p>
    </div>
  );
}
