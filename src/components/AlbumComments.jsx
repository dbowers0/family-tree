import { useState, useEffect } from "react";
import { MessageCircle, Trash2, Send } from "lucide-react";
import * as api from "../lib/api";

/* Comments on one album, within one tree. Loaded when the album is opened
   rather than with the tree — most albums are never commented on, and the
   scrapbook grid would otherwise pull every thread it might need. */

const when = (iso) => {
  const d = new Date(iso);
  const mins = Math.floor((Date.now() - d) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)}h ago`;
  if (mins < 60 * 24 * 7) return `${Math.floor(mins / (60 * 24))}d ago`;
  return d.toLocaleDateString();
};
const who = (email) => (email || "someone").split("@")[0];

export default function AlbumComments({ treeId, personId, albumId, user, isOwner }) {
  const [items, setItems] = useState(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setItems(null); setErr("");
    api.listAlbumComments(treeId, personId, albumId)
      .then(setItems)
      .catch((e) => { setItems([]); setErr(e.message); });
  }, [treeId, personId, albumId]);

  const send = async () => {
    const b = body.trim();
    if (!b) return;
    setBusy(true); setErr("");
    try {
      const row = await api.addAlbumComment(treeId, personId, albumId, b, user);
      setItems((cur) => [...(cur ?? []), row]);
      setBody("");
    } catch (e) {
      setErr(/relation .* does not exist/i.test(e.message)
        ? "Comments aren't set up on this database yet — run add-album-comments.sql."
        : e.message);
    }
    setBusy(false);
  };

  const remove = async (c) => {
    if (!window.confirm("Delete this comment?")) return;
    try {
      await api.deleteAlbumComment(c.id);
      setItems((cur) => cur.filter((x) => x.id !== c.id));
    } catch (e) { setErr(e.message); }
  };

  return (
    <div className="mt-4 border-t border-gray-200 pt-3">
      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
        <MessageCircle size={13} />
        {items?.length ? `${items.length} comment${items.length === 1 ? "" : "s"}` : "Comments"}
      </h4>

      {err && <p className="text-xs text-red-600 mb-2">{err}</p>}

      {items === null ? (
        <p className="text-xs text-gray-400">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-gray-500 mb-2">
          No comments yet — say who's in the photo, or when it was taken.
        </p>
      ) : (
        <div className="space-y-2 mb-2 max-h-52 overflow-y-auto">
          {items.map((c) => (
            <div key={c.id} className="flex items-start gap-2 group">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-gray-500">
                  <b className="font-medium text-gray-700" title={c.author_email}>{who(c.author_email)}</b>
                  {" · "}{when(c.created_at)}
                </div>
                <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{c.body}</p>
              </div>
              {/* Visible on touch, where there is no hover to reveal it. On a
                  pointer device it stays quiet until the comment is hovered. */}
              {(isOwner || c.author_id === user.id) && (
                <button aria-label="Delete comment" title="Delete comment" onClick={() => remove(c)}
                  className="p-1.5 -m-0.5 text-gray-400 hover:text-red-600 flex-shrink-0
                             opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 transition-opacity">
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2">
        <label htmlFor="album-comment" className="sr-only">Add a comment</label>
        <textarea id="album-comment" rows={2} value={body} onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); }}
          placeholder="Add a comment…"
          className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y" />
        <button disabled={busy || !body.trim()} onClick={send}
          className="flex items-center gap-1.5 px-3 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 flex-shrink-0">
          <Send size={14} /> Post
        </button>
      </div>
    </div>
  );
}
