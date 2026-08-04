import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ChevronLeft, Globe, Lock, Trash2, Link as LinkIcon, Check, Users, AlertTriangle,
  Upload, Download, KeyRound, Clock,
} from "lucide-react";
import * as api from "../lib/api";
import { diffTree } from "../lib/ops";
import { supabase } from "../lib/supabase";
import { Field, TInput, TSelect } from "./ui";


const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const Section = ({ title, desc, children }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
    <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
    {desc && <p className="text-xs text-gray-500 mt-1 mb-3 leading-relaxed">{desc}</p>}
    {!desc && <div className="mb-3" />}
    {children}
  </div>
);

export default function TreeSettings({ user }) {
  const { id } = useParams();
  const navigate = useNavigate();

  const [tree, setTree] = useState(null);
  const [role, setRole] = useState(null);
  const [loadErr, setLoadErr] = useState("");

  const [name, setName] = useState("");
  const [nameMsg, setNameMsg] = useState("");

  const [visBusy, setVisBusy] = useState(false);
  const [confirmPublic, setConfirmPublic] = useState(false);

  const [shares, setShares] = useState([]);
  const [requests, setRequests] = useState([]);
  const [reqBusy, setReqBusy] = useState(null);
  const [reqErr, setReqErr] = useState("");
  const [email, setEmail] = useState("");
  const [shareRole, setShareRole] = useState("viewer");
  const [shareErr, setShareErr] = useState("");
  const [shareNotice, setShareNotice] = useState("");

  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [importMsg, setImportMsg] = useState("");
  const fileRef = useRef();
  const [delBusy, setDelBusy] = useState(false);

  const isOwner = role === "owner";
  const isPublic = tree?.visibility === "public";
  const treeUrl = `${window.location.origin}/tree/${id}`;

  useEffect(() => {
    (async () => {
      try {
        const row = await api.getTree(id);
        setTree(row);
        setName(row.name);
        setRole(await api.myRole(row, user));
      } catch {
        setLoadErr("Can't open this tree — it may have been deleted, or you no longer have access.");
      }
    })();
  }, [id, user]);

  useEffect(() => {
    if (isOwner) api.listShares(id).then(setShares).catch((e) => setShareErr(e.message));
  }, [id, isOwner]);

  const loadRequests = () => api.listAccessRequests(id).then(setRequests).catch(() => setRequests([]));
  useEffect(() => { if (isOwner) loadRequests(); }, [id, isOwner]);

  /* Approving writes the share and closes the request in one server call, so
     the two can't end up disagreeing. The granted role is passed separately
     from the requested one — an edit request can be approved as read-only
     rather than refused outright. */
  const decide = async (req, approve, role) => {
    setReqBusy(req.id); setReqErr("");
    try {
      await api.decideAccessRequest(req.id, approve, role ?? null);
      await Promise.all([loadRequests(), api.listShares(id).then(setShares)]);
    } catch (e) { setReqErr(e.message); }
    setReqBusy(null);
  };

  const saveName = async () => {
    const n = name.trim();
    if (!n || n === tree.name) return;
    try {
      await api.renameTree(id, n);
      setTree((t) => ({ ...t, name: n }));
      setNameMsg("Saved");
      setTimeout(() => setNameMsg(""), 1500);
    } catch (e) { setNameMsg(e.message); }
  };

  const setVisibility = async (next) => {
    setVisBusy(true);
    try {
      await api.setTreeVisibility(id, next);
      setTree((t) => ({ ...t, visibility: next }));
      setConfirmPublic(false);
    } catch (e) { setShareErr(e.message); }
    setVisBusy(false);
  };

  const addShare = async () => {
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) { setShareErr("That doesn't look like a complete email address."); return; }
    if (em === (user.email || "").toLowerCase()) {
      setShareErr("That's your own email — as the owner you already have full access."); return;
    }
    try {
      await api.addShare(id, em, shareRole);
      setEmail(""); setShareErr(""); setShareNotice("");
      setShares(await api.listShares(id));
      const { data: exists, error } = await supabase.rpc("email_exists", { _email: em });
      if (!error && exists === false) {
        setShareNotice(`${em} doesn't have an account yet. The invitation is saved — they'll see this tree as soon as they sign up with exactly that address. If you expected them to have one, double-check the spelling.`);
      }
    } catch (e) { setShareErr(e.message); }
  };

  const removeShare = async (em) => {
    try { await api.removeShare(id, em); setShares(await api.listShares(id)); }
    catch (e) { setShareErr(e.message); }
  };

  const copyLink = () => {
    navigator.clipboard.writeText(treeUrl).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 1500);
    });
  };

  const exportTree = () => {
    const blob = new Blob(
      [JSON.stringify({ name: tree.name, people: tree.data?.people ?? {}, unions: tree.data?.unions ?? [] }, null, 2)],
      { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = tree.name.replace(/\s+/g, "_") + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  /* Import replaces this tree's contents. It goes through the normal ops path,
     so it lands in change history and the previous contents stay restorable. */
  const importFile = (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const parsed = JSON.parse(r.result);
        if (!parsed.people || !Array.isArray(parsed.unions)) throw new Error("bad shape");
        const count = Object.keys(parsed.people).length;
        if (!window.confirm(
          `Replace everything in "${tree.name}" with ${count} people from this file?\n\n` +
          `The current contents stay in change history, so this can be undone.`)) return;
        const cur = { people: tree.data?.people ?? {}, unions: tree.data?.unions ?? [] };
        const next = { people: parsed.people, unions: parsed.unions };
        await api.applyTreeOps(id, diffTree(cur, next));
        const row = await api.getTree(id);
        setTree(row);
        setImportMsg(`Imported ${count} people.`);
        setTimeout(() => setImportMsg(""), 4000);
      } catch {
        setImportMsg("That doesn't look like a Stemmatix export file.");
      }
    };
    r.readAsText(f);
  };

  const deleteTree = async () => {
    setDelBusy(true);
    try { await api.deleteTree(id); navigate("/"); }
    catch (e) { setShareErr(e.message); setDelBusy(false); }
  };

  if (loadErr) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6 max-w-md text-center">
          <p className="text-sm text-gray-700 mb-4">{loadErr}</p>
          <button onClick={() => navigate("/")} className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">My trees</button>
        </div>
      </div>
    );
  }
  if (!tree) return <div className="min-h-screen bg-gray-100 flex items-center justify-center text-gray-500">Loading…</div>;

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="max-w-2xl mx-auto px-5 py-6">
        <button onClick={() => navigate(`/tree/${id}`)} className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 mb-4">
          <ChevronLeft size={16} /> Back to {tree.name}
        </button>
        <h1 className="text-2xl font-bold text-gray-800 mb-1">Tree settings</h1>
        <p className="text-sm text-gray-500 mb-5">{tree.name}</p>

        {!isOwner && (
          <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
            <p className="text-sm text-gray-700">
              Only the person who created this tree can change its settings.
              {role === "editor" && " You can edit the tree itself from the tree view."}
            </p>
          </div>
        )}

        {isOwner && (
          <>
            <Section title="Tree name">
              <div className="flex gap-2">
                <div className="flex-1">
                  <TInput aria-label="Tree name" value={name} onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && saveName()} />
                </div>
                <button onClick={saveName} disabled={!name.trim() || name.trim() === tree.name}
                  className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40">
                  Save
                </button>
              </div>
              {nameMsg && <p className="text-xs text-emerald-700 mt-2">{nameMsg}</p>}
            </Section>

            {/* ---------- Visibility ---------- */}
            <Section
              title="Who can find this tree"
              desc="Private trees are visible only to you and the people you invite below. Public trees can be searched and viewed by anyone with a Stemmatix account.">
              <div className={`flex items-start gap-3 rounded-lg border p-3.5 ${isPublic ? "border-amber-200 bg-amber-50" : "border-gray-200 bg-gray-50"}`}>
                <span className={`mt-0.5 ${isPublic ? "text-amber-600" : "text-gray-500"}`}>
                  {isPublic ? <Globe size={18} /> : <Lock size={18} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-gray-800">
                    {isPublic ? "Public" : "Private"}
                  </div>
                  <p className="text-xs text-gray-600 mt-0.5 leading-relaxed">
                    {isPublic
                      ? "Anyone with a Stemmatix account can search for and view this tree. Documents and change history remain limited to the people invited below."
                      : "Only you and the people invited below can see this tree."}
                  </p>
                </div>
              </div>

              {!isPublic && !confirmPublic && (
                <button onClick={() => setConfirmPublic(true)}
                  className="mt-3 flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">
                  <Globe size={14} /> Make this tree public
                </button>
              )}

              {!isPublic && confirmPublic && (
                <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={16} className="text-amber-600 mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-xs text-amber-900 leading-relaxed">
                        <b>Anyone with a Stemmatix account will be able to find and view this tree,
                        including full details for living relatives</b> — names, dates, places, photos
                        and profiles. Your family hasn't been asked about this, so it's worth checking
                        with them first.
                      </p>
                      <p className="text-xs text-amber-800 mt-2 leading-relaxed">
                        Documents and change history stay private to the people you've invited. You can
                        switch back to private at any time, but anything already seen can't be unseen.
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 mt-3">
                    <button onClick={() => setConfirmPublic(false)} disabled={visBusy}
                      className="px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
                    <button onClick={() => setVisibility("public")} disabled={visBusy}
                      className="px-3 py-1.5 text-xs bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50">
                      {visBusy ? "Publishing…" : "Yes, make it public"}
                    </button>
                  </div>
                </div>
              )}

              {isPublic && (
                <button onClick={() => setVisibility("private")} disabled={visBusy}
                  className="mt-3 flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
                  <Lock size={14} /> {visBusy ? "Working…" : "Make this tree private"}
                </button>
              )}
            </Section>

            {/* ---------- Requests ----------
                Only rendered when something is waiting: a permanently empty
                "no requests" panel is furniture on a page people visit to
                change one setting. */}
            {requests.length > 0 && (
              <div className="bg-white rounded-xl border border-amber-200 p-5 mb-4">
                <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                  <KeyRound size={15} className="text-amber-600" />
                  {requests.length} {requests.length === 1 ? "person wants" : "people want"} access
                </h3>
                <p className="text-xs text-gray-500 mt-1 mb-3 leading-relaxed">
                  Approving adds them to the list below. Nothing has been shared yet.
                </p>
                {reqErr && <p className="text-xs text-red-600 mb-2">{reqErr}</p>}

                {requests.map((r) => (
                  <div key={r.id} className="border border-gray-200 rounded-xl p-3.5 mb-2">
                    <div className="text-sm text-gray-800 break-all">{r.requester_email}</div>
                    <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
                      <Clock size={11} /> asked for{" "}
                      <b className="font-medium">{r.role_wanted === "editor" ? "edit" : "read"} access</b>
                    </div>
                    {r.message && (
                      <p className="text-sm text-gray-600 mt-1.5 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-2 whitespace-pre-wrap">
                        {r.message}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2 mt-2.5">
                      <button disabled={reqBusy === r.id} onClick={() => decide(r, true, r.role_wanted)}
                        className="px-3 py-1.5 text-sm bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50">
                        Give {r.role_wanted === "editor" ? "edit" : "read"} access
                      </button>
                      {r.role_wanted === "editor" && (
                        <button disabled={reqBusy === r.id} onClick={() => decide(r, true, "viewer")}
                          className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
                          Read only instead
                        </button>
                      )}
                      <div className="flex-1" />
                      <button disabled={reqBusy === r.id} onClick={() => decide(r, false)}
                        className="px-3 py-1.5 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50">
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ---------- People with access ---------- */}
            <Section
              title="People with access"
              desc="Invite family by email. They must sign in with the exact address you enter — a typo leaves them locked out with no error on your side.">
              <div className="flex gap-2">
                <div className="flex-1">
                  <TInput type="email" placeholder="name@example.com" value={email}
                    aria-label="Email address to invite"
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addShare()} />
                </div>
                <div className="w-32">
                  <TSelect aria-label="Access level" value={shareRole} onChange={(e) => setShareRole(e.target.value)}>
                    <option value="viewer">Can view</option>
                    <option value="editor">Can edit</option>
                  </TSelect>
                </div>
                <button onClick={addShare} disabled={!EMAIL_RE.test(email.trim())}
                  className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40">
                  Invite
                </button>
              </div>
              {shareErr && <p className="text-xs text-red-600 mt-2">{shareErr}</p>}
              {shareNotice && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-2 leading-relaxed">{shareNotice}</p>}

              {shares.length > 0 ? (
                <div className="mt-4 border-t border-gray-100 pt-2">
                  {shares.map((s) => (
                    <div key={s.email} className="flex items-center justify-between py-2">
                      <div className="min-w-0">
                        <div className="text-sm text-gray-800 truncate">{s.email}</div>
                        <div className="text-xs text-gray-500">{s.role === "editor" ? "Can edit" : "Can view"}</div>
                      </div>
                      <button aria-label={`Remove ${s.email}`} onClick={() => removeShare(s.email)}
                        className="p-2 text-gray-500 hover:text-red-600 rounded hover:bg-gray-100 flex-shrink-0">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 mt-4 flex items-center gap-1.5">
                  <Users size={14} /> Nobody else has access yet.
                </p>
              )}

              <button onClick={copyLink}
                className="w-full mt-4 flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">
                {copied ? <><Check size={14} className="text-emerald-600" /> Link copied</> : <><LinkIcon size={14} /> Copy link to this tree</>}
              </button>
            </Section>

            <Section
              title="Backup & import"
              desc="Export downloads this tree as a file you can keep or load back later. Importing replaces this tree's contents — the current version stays in change history, so it can be undone.">
              <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={importFile} />
              <div className="flex gap-2">
                <button onClick={exportTree}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">
                  <Download size={14} /> Export a backup
                </button>
                <button onClick={() => fileRef.current.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">
                  <Upload size={14} /> Import a file
                </button>
              </div>
              {importMsg && <p className="text-xs text-gray-600 mt-2">{importMsg}</p>}
            </Section>

            {/* ---------- Danger zone ---------- */}
            <div className="bg-white rounded-xl border border-red-200 p-5">
              <h3 className="text-sm font-semibold text-red-700">Danger zone</h3>
              <p className="text-xs text-gray-500 mt-1 mb-3 leading-relaxed">
                Deleting this tree removes it for everyone it's shared with, along with its change
                history. This can't be undone — export a backup from the tree menu first if you're unsure.
              </p>
              {!confirmDelete ? (
                <button onClick={() => setConfirmDelete(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-red-300 text-red-600 rounded-lg hover:bg-red-50">
                  <Trash2 size={14} /> Delete this tree
                </button>
              ) : (
                <div className="rounded-lg border border-red-300 bg-red-50 p-3.5">
                  <p className="text-xs text-red-900">
                    Permanently delete <b>{tree.name}</b> and its {Object.keys(tree.data?.people ?? {}).length} people?
                  </p>
                  <div className="flex justify-end gap-2 mt-3">
                    <button onClick={() => setConfirmDelete(false)} disabled={delBusy}
                      className="px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
                    <button onClick={deleteTree} disabled={delBusy}
                      className="px-3 py-1.5 text-xs bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50">
                      {delBusy ? "Deleting…" : "Permanently delete"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
