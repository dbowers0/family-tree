import { useState, useEffect } from "react";
import { KeyRound, Check, Clock } from "lucide-react";
import * as api from "../lib/api";

/* Asking to be let into a tree.

   Shown in the two places you can be shut out: the "can't open this tree"
   screen, and a public tree you're only visiting. Nothing here grants
   anything — the owner's approval is what writes the share row. */

export default function RequestAccess({ treeId, user, compact = false }) {
  const [existing, setExisting] = useState(undefined);   // undefined = loading
  const [role, setRole] = useState("viewer");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.myAccessRequest(treeId, user).then(setExisting).catch(() => setExisting(null));
  }, [treeId, user]);

  const send = async () => {
    setBusy(true); setErr("");
    try {
      const row = await api.requestAccess(treeId, role, message.trim(), user);
      setExisting(row);
    } catch (e) {
      setErr(/relation .* does not exist/i.test(e.message)
        ? "Access requests aren't set up on this database yet — run add-access-requests.sql."
        : /duplicate key/i.test(e.message)
        ? "You've already asked — the owner hasn't answered yet."
        : e.message);
    }
    setBusy(false);
  };

  if (existing === undefined) return null;

  if (existing?.status === "pending") {
    return (
      <div className="flex items-start gap-2.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-left">
        <Clock size={15} className="text-amber-600 mt-0.5 flex-shrink-0" />
        <p className="text-xs text-amber-900 leading-relaxed">
          <b>Request sent.</b> The owner has been asked for{" "}
          {existing.role_wanted === "editor" ? "edit" : "read"} access. You'll be able to open the
          tree as soon as they approve it.
        </p>
      </div>
    );
  }

  if (existing?.status === "denied") {
    return (
      <p className="text-xs text-gray-500 text-left">
        Your last request wasn't approved. Ask the owner directly if you think that was a mistake.
      </p>
    );
  }

  if (existing?.status === "approved") {
    return (
      <div className="flex items-start gap-2.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-left">
        <Check size={15} className="text-emerald-600 mt-0.5 flex-shrink-0" />
        <p className="text-xs text-emerald-900">Approved — reload the page to open the tree.</p>
      </div>
    );
  }

  return (
    <div className="text-left">
      {!compact && (
        <p className="text-xs text-gray-500 mb-2">
          Or ask the owner yourself — they'll see it on the tree's settings page.
        </p>
      )}
      <div className="flex flex-wrap gap-2 items-center">
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level"
          className="border border-gray-300 rounded-lg px-2 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400">
          <option value="viewer">Read access</option>
          <option value="editor">Edit access</option>
        </select>
        <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500}
          placeholder="Who you are (optional)" aria-label="Message to the owner"
          className="flex-1 min-w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
        <button disabled={busy} onClick={send}
          className="flex items-center gap-1.5 px-3 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
          <KeyRound size={14} /> {busy ? "Sending…" : "Request access"}
        </button>
      </div>
      {err && <p className="text-xs text-red-600 mt-2">{err}</p>}
    </div>
  );
}
