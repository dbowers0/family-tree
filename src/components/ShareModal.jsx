import { useState, useEffect } from "react";
import { Trash2, Link as LinkIcon, Check, Globe, Lock } from "lucide-react";
import * as api from "../lib/api";
import { supabase } from "../lib/supabase";
import { Modal, TInput, TSelect } from "./ui";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ShareModal({ treeId, user, visibility, onVisibilityChange, onClose }) {
  const [shares, setShares] = useState([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirmPublic, setConfirmPublic] = useState(false);
  const [visBusy, setVisBusy] = useState(false);

  const isPublic = visibility === "public";

  const setVisibility = async (next) => {
    setVisBusy(true); setErr("");
    try {
      await api.setTreeVisibility(treeId, next);
      onVisibilityChange?.(next);
      setConfirmPublic(false);
    } catch (e) { setErr(e.message); }
    setVisBusy(false);
  };

  const load = () => api.listShares(treeId).then(setShares).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [treeId]);

  const valid = EMAIL_RE.test(email.trim());

  const add = async () => {
    const em = email.trim().toLowerCase();
    if (!valid) { setErr("That doesn't look like a complete email address."); return; }
    if (user && em === (user.email || "").toLowerCase()) {
      setErr("That's your own email — as the owner you already have full access.");
      return;
    }
    try {
      await api.addShare(treeId, em, role);
      setEmail(""); setErr(""); setNotice(""); load();
      // let the owner know whether this person has an account yet
      const { data: exists, error: rpcErr } = await supabase.rpc("email_exists", { _email: em });
      if (!rpcErr && exists === false) {
        setNotice(`${em} doesn't have an account yet. The share is saved — they'll see the tree as soon as they create an account with exactly that email. (If you expected them to have one, double-check the spelling.)`);
      }
    } catch (e) { setErr(e.message); }
  };

  const remove = async (em) => {
    try { await api.removeShare(treeId, em); load(); } catch (e) { setErr(e.message); }
  };

  const copyLink = () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <Modal title="Share this tree" onClose={onClose}>
      <p className="text-xs text-gray-500 mb-3">
        People you add can open this tree at this page's link. <b>They must sign in with the exact
        email you enter here</b> — double-check for typos, since a misspelled address will leave
        them locked out with no error on your side.
      </p>
      <div className="flex gap-2 mb-1">
        <div className="flex-1"><TInput type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} /></div>
        <div className="w-28">
          <TSelect value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="viewer">Can view</option>
            <option value="editor">Can edit</option>
          </TSelect>
        </div>
      </div>
      <button onClick={add} disabled={!valid} className="w-full mt-2 px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40">Add person</button>
      {err && <p className="text-xs text-red-600 mt-2">{err}</p>}
      {notice && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-2">{notice}</p>}

      {shares.length > 0 && (
        <div className="mt-4 border-t border-gray-100 pt-3">
          {shares.map((s) => (
            <div key={s.email} className="flex items-center justify-between py-1.5">
              <div>
                <div className="text-sm text-gray-800">{s.email}</div>
                <div className="text-xs text-gray-500">{s.role === "editor" ? "Can edit" : "Can view"}</div>
              </div>
              <button onClick={() => remove(s.email)} className="p-1.5 text-gray-400 hover:text-red-600 rounded hover:bg-gray-100"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}

      <button onClick={copyLink} className="w-full mt-4 flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">
        {copied ? <><Check size={14} className="text-emerald-600" /> Copied!</> : <><LinkIcon size={14} /> Copy link</>}
      </button>

      {/* Who can find this tree */}
      <div className="mt-5 pt-4 border-t border-gray-100">
        <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Who can find this tree</h4>

        <div className={`flex items-start gap-2.5 rounded-lg border p-3 ${isPublic ? "border-amber-200 bg-amber-50" : "border-gray-200"}`}>
          <span className={`mt-0.5 ${isPublic ? "text-amber-600" : "text-gray-500"}`}>
            {isPublic ? <Globe size={16} /> : <Lock size={16} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-gray-800">{isPublic ? "Public" : "Private"}</div>
            <p className="text-xs text-gray-600 mt-0.5">
              {isPublic
                ? "Anyone with a Stemmatix account can search for and view this tree. Documents and change history stay limited to people you've added above."
                : "Only you and the people you've added above can see this tree."}
            </p>
          </div>
        </div>

        {!isPublic && !confirmPublic && (
          <button onClick={() => setConfirmPublic(true)}
            className="mt-2 text-xs text-blue-600 hover:underline">
            Make this tree public…
          </button>
        )}

        {!isPublic && confirmPublic && (
          <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs text-amber-900">
              <b>Anyone with a Stemmatix account will be able to find and view this tree, including
              full details for living relatives</b> — names, dates, places, photos and profiles.
              Your family hasn't been asked about this, so it's worth checking with them first.
            </p>
            <p className="text-xs text-amber-800 mt-1.5">
              Documents and change history stay private to people you've shared with. You can switch
              back to private at any time, but anything already seen can't be unseen.
            </p>
            <div className="flex justify-end gap-2 mt-2.5">
              <button onClick={() => setConfirmPublic(false)} disabled={visBusy}
                className="px-3 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-gray-50">Cancel</button>
              <button onClick={() => setVisibility("public")} disabled={visBusy}
                className="px-3 py-1 text-xs bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50">
                {visBusy ? "Publishing…" : "Yes, make it public"}
              </button>
            </div>
          </div>
        )}

        {isPublic && (
          <button onClick={() => setVisibility("private")} disabled={visBusy}
            className="mt-2 text-xs text-blue-600 hover:underline disabled:opacity-50">
            {visBusy ? "Working…" : "Make this tree private again"}
          </button>
        )}
      </div>
    </Modal>
  );
}
