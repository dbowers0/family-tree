import { useState, useEffect } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, MessagesSquare, Plus, Trash2, Send } from "lucide-react";
import * as api from "../lib/api";

/* ================= Family threads =================
   Reddit-shaped, family-sized: members start a topic — an event, remembering
   someone, a question — and reply underneath. Flat replies, newest topics
   where the talk is.

   Members only, viewer included. Public visitors never reach this page from
   the UI, and if they paste the URL, RLS returns them nothing — the empty
   state here is a courtesy message over an already-locked door.
=================================================== */

const when = (iso) => {
  const d = new Date(iso);
  const mins = Math.floor((Date.now() - d) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)}h ago`;
  if (mins < 60 * 24 * 7) return `${Math.floor(mins / (60 * 24))}d ago`;
  return d.toLocaleDateString();
};

/* "darius" from darius@… — an email is the identity we have, but the local
   part reads far more like a name in a conversation. Full email in the title
   attribute for the ambiguous-cousins case. */
const who = (email) => (email || "someone").split("@")[0];

export default function ThreadsPage({ user }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get("t");

  const [tree, setTree] = useState(null);
  const [role, setRole] = useState(null);
  const [threads, setThreads] = useState(null);   // null = loading
  const [err, setErr] = useState("");

  const [composing, setComposing] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const [posts, setPosts] = useState(null);
  const [reply, setReply] = useState("");

  const isMember = role !== null && role !== "public";
  const isOwner = role === "owner";
  const thread = openId && threads ? threads.find((t) => t.id === openId) : null;

  useEffect(() => {
    (async () => {
      try {
        const row = await api.getTree(id);
        setTree(row);
        setRole(await api.myRole(row, user));
      } catch {
        setErr("Can't open this tree — it may have been deleted, or you no longer have access.");
      }
    })();
  }, [id, user]);

  useEffect(() => {
    if (!isMember) return;
    api.listThreads(id).then(setThreads).catch((e) => setErr(e.message));
  }, [id, isMember]);

  useEffect(() => {
    if (!openId || !isMember) { setPosts(null); return; }
    setPosts(null);
    api.listThreadPosts(openId).then(setPosts).catch((e) => setErr(e.message));
  }, [openId, isMember]);

  const startThread = async () => {
    const t = title.trim(), b = body.trim();
    if (!t) return;
    setBusy(true); setErr("");
    try {
      const row = await api.createThread(id, t, b, user);
      setThreads((cur) => [{ ...row, reply_count: 0 }, ...(cur ?? [])]);
      setTitle(""); setBody(""); setComposing(false);
      setSearchParams({ t: row.id });
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const sendReply = async () => {
    const b = reply.trim();
    if (!b || !thread) return;
    setBusy(true); setErr("");
    try {
      const row = await api.addThreadPost(id, thread.id, b, user);
      setPosts((cur) => [...(cur ?? []), row]);
      setThreads((cur) => cur.map((t) => t.id === thread.id
        ? { ...t, reply_count: t.reply_count + 1, last_post_at: row.created_at } : t));
      setReply("");
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const removePost = async (post) => {
    if (!window.confirm("Delete this reply?")) return;
    try {
      await api.deleteThreadPost(post.id);
      setPosts((cur) => cur.filter((p) => p.id !== post.id));
      setThreads((cur) => cur.map((t) => t.id === thread.id
        ? { ...t, reply_count: Math.max(0, t.reply_count - 1) } : t));
    } catch (e) { setErr(e.message); }
  };

  const removeThread = async (t) => {
    if (!window.confirm(`Delete "${t.title}" and all its replies?`)) return;
    try {
      await api.deleteThread(t.id);
      setThreads((cur) => cur.filter((x) => x.id !== t.id));
      if (openId === t.id) setSearchParams({});
    } catch (e) { setErr(e.message); }
  };

  /* ---------- frame ---------- */
  if (err && !tree) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
        <p className="text-sm text-gray-600">{err}</p>
      </div>
    );
  }
  if (tree && role !== null && !isMember) {
    // pasted URL without membership — mirror what RLS would say, politely
    return (
      <div className="min-h-screen bg-gray-100 flex flex-col items-center justify-center p-6 text-center">
        <MessagesSquare size={28} className="text-gray-300 mb-3" />
        <p className="text-sm text-gray-700 mb-1">Family threads are for members of this tree</p>
        <p className="text-xs text-gray-500 mb-4">Ask the owner to share the tree with you to join the conversation.</p>
        <button onClick={() => navigate(`/tree/${id}`)}
          className="px-4 py-2 text-sm border border-gray-300 bg-white rounded-lg hover:bg-gray-50 text-gray-700">
          Back to the tree
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="max-w-2xl mx-auto px-4 py-6">
        <div className="flex items-center gap-2 mb-5">
          <button onClick={() => (openId ? setSearchParams({}) : navigate(`/tree/${id}`))}
            className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 py-2 pr-2">
            <ChevronLeft size={16} /> {openId ? "All threads" : (tree?.name ?? "Tree")}
          </button>
          <h1 className="font-semibold text-gray-800 flex items-center gap-2 ml-auto">
            <MessagesSquare size={17} /> Family threads
          </h1>
        </div>

        {err && <p className="text-sm text-red-600 mb-3">{err}</p>}

        {/* ---------- one thread ---------- */}
        {thread ? (
          <div>
            <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold text-gray-800">{thread.title}</h2>
                {(isOwner || thread.author_email === user.email) && (
                  <button aria-label="Delete thread" onClick={() => removeThread(thread)}
                    className="p-1.5 -m-1 text-gray-400 hover:text-red-600"><Trash2 size={15} /></button>
                )}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                <span title={thread.author_email}>{who(thread.author_email)}</span> · {when(thread.created_at)}
              </div>
              {thread.body && <p className="text-sm text-gray-700 mt-2 whitespace-pre-wrap">{thread.body}</p>}
            </div>

            {posts === null ? (
              <p className="text-sm text-gray-400 py-4 text-center">Loading replies…</p>
            ) : (
              posts.map((p) => (
                <div key={p.id} className="bg-white rounded-xl border border-gray-200 p-3.5 mb-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-xs text-gray-500">
                      <b className="text-gray-700 font-medium" title={p.author_email}>{who(p.author_email)}</b> · {when(p.created_at)}
                    </div>
                    {(isOwner || p.author_id === user.id) && (
                      <button aria-label="Delete reply" onClick={() => removePost(p)}
                        className="p-1.5 -m-1 text-gray-400 hover:text-red-600"><Trash2 size={14} /></button>
                    )}
                  </div>
                  <p className="text-sm text-gray-800 mt-1 whitespace-pre-wrap">{p.body}</p>
                </div>
              ))
            )}

            <div className="bg-white rounded-xl border border-gray-200 p-3 mt-3">
              <label htmlFor="thread-reply" className="sr-only">Reply</label>
              <textarea id="thread-reply" rows={3} value={reply} onChange={(e) => setReply(e.target.value)}
                placeholder="Write a reply…"
                className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y" />
              <div className="flex justify-end mt-2">
                <button disabled={busy || !reply.trim()} onClick={sendReply}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                  <Send size={14} /> Reply
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* ---------- thread list ---------- */
          <div>
            {composing ? (
              <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4">
                <label htmlFor="thread-title" className="sr-only">Topic</label>
                <input id="thread-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200}
                  placeholder="What's the topic? (an event, a memory, a question…)"
                  className="w-full text-sm font-medium border border-gray-200 rounded-lg px-3 py-2 mb-2 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                <label htmlFor="thread-body" className="sr-only">Details</label>
                <textarea id="thread-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)}
                  placeholder="Say more about it (optional)"
                  className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y" />
                <div className="flex justify-end gap-2 mt-2">
                  <button onClick={() => setComposing(false)}
                    className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-600">Cancel</button>
                  <button disabled={busy || !title.trim()} onClick={startThread}
                    className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                    Start thread
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => setComposing(true)}
                className="w-full flex items-center gap-2 bg-white rounded-xl border border-gray-200 hover:border-gray-300 hover:bg-gray-50 p-4 mb-4 text-sm text-gray-500">
                <Plus size={16} /> Start a new thread
              </button>
            )}

            {threads === null ? (
              <p className="text-sm text-gray-400 py-8 text-center">Loading…</p>
            ) : threads.length === 0 ? (
              <div className="text-center py-10">
                <MessagesSquare size={28} className="mx-auto text-gray-300 mb-3" />
                <p className="text-sm text-gray-600">No threads yet</p>
                <p className="text-xs text-gray-500 mt-1">Start one — a reunion, a memory, a question for the family.</p>
              </div>
            ) : (
              threads.map((t) => (
                <button key={t.id} onClick={() => setSearchParams({ t: t.id })}
                  className="w-full text-left bg-white rounded-xl border border-gray-200 hover:border-gray-300 hover:bg-gray-50 p-4 mb-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium text-gray-800 truncate">{t.title}</span>
                    <span className="text-xs text-gray-400 flex-shrink-0">{when(t.last_post_at)}</span>
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    <span title={t.author_email}>{who(t.author_email)}</span>
                    {" · "}{t.reply_count} {t.reply_count === 1 ? "reply" : "replies"}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
