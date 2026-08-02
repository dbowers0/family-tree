import { useState, useEffect, useMemo, useRef } from "react";
import { History, RotateCcw, X, Clock } from "lucide-react";
import * as api from "../lib/api";
import { describeOps } from "../lib/ops";

const relTime = (iso) => {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 604800) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
};

const exactTime = (iso) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function HistoryModal({ treeId, tree, canEdit, onClose, onRestored }) {
  const [revisions, setRevisions] = useState(null);
  const [err, setErr] = useState("");
  const [confirming, setConfirming] = useState(null); // version awaiting confirmation
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.listRevisions(treeId).then(setRevisions).catch((e) => setErr(e.message));
  }, [treeId]);

  /* dialog behaviour: focus on open, Escape to close, focus returned after */
  const panelRef = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    panelRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); opener?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Names for people who have since been deleted still live inside the ops that
     removed them, so pull those in as a fallback lookup. */
  const names = useMemo(() => {
    const map = { ...(tree?.people ?? {}) };
    for (const rev of revisions ?? []) {
      for (const op of rev.ops ?? []) {
        if (op.person && !map[op.id]) map[op.id] = op.person;
      }
    }
    return map;
  }, [revisions, tree]);

  const restore = async (version) => {
    setBusy(true); setErr("");
    try {
      const res = await api.restoreRevision(treeId, version);
      onRestored(res);
      onClose();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
      setConfirming(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onMouseDown={onClose}>
      <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Change history"
        className="bg-white rounded-xl shadow-2xl w-[34rem] max-w-full max-h-[80vh] flex flex-col focus:outline-none"
        onMouseDown={(e) => e.stopPropagation()}>

        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-800 flex items-center gap-2">
            <History size={17} /> Change history
          </h3>
          <button aria-label="Close" onClick={onClose} className="p-2 -m-2 text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {err && <p className="text-sm text-red-600 mb-3">{err}</p>}

          {revisions === null ? (
            <p className="text-sm text-gray-500 py-8 text-center">Loading…</p>
          ) : revisions.length === 0 ? (
            <div className="text-center py-10">
              <Clock size={28} className="mx-auto text-gray-300 mb-3" />
              <p className="text-sm text-gray-500">No changes recorded yet.</p>
              <p className="text-xs text-gray-500 mt-1">Edits made from now on will show up here.</p>
            </div>
          ) : (
            revisions.map((rev, i) => {
              const lines = describeOps(rev.ops, names);
              const isCurrent = i === 0;
              return (
                <div key={rev.id} className="flex gap-3 py-3 border-b border-gray-100 last:border-0">
                  <div className="flex flex-col items-center pt-1">
                    <div className={`w-2.5 h-2.5 rounded-full ${isCurrent ? "bg-emerald-500" : "bg-gray-300"}`} />
                    {i < revisions.length - 1 && <div className="flex-1 w-px bg-gray-200 mt-1" />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs text-gray-500" title={exactTime(rev.created_at)}>
                        {relTime(rev.created_at)}
                      </span>
                      <span className="text-xs text-gray-500 truncate">
                        · {rev.author_email ?? "a deleted account"}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-1.5">
                          Current
                        </span>
                      )}
                    </div>

                    <ul className="mt-1 space-y-0.5">
                      {lines.slice(0, 4).map((l, k) => (
                        <li key={k} className="text-sm text-gray-700">{l}</li>
                      ))}
                      {lines.length > 4 && (
                        <li className="text-xs text-gray-500">+ {lines.length - 4} more change{lines.length - 4 === 1 ? "" : "s"}</li>
                      )}
                      {lines.length === 0 && <li className="text-sm text-gray-500">Minor edit</li>}
                    </ul>

                    {canEdit && !isCurrent && (
                      confirming === rev.version ? (
                        <div className="mt-2 flex items-center gap-2">
                          <span className="text-xs text-gray-500">Restore the tree to this point?</span>
                          <button disabled={busy} onClick={() => restore(rev.version)}
                            className="text-xs px-2 py-1 bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-50">
                            {busy ? "Restoring…" : "Yes, restore"}
                          </button>
                          <button disabled={busy} onClick={() => setConfirming(null)}
                            className="text-xs px-2 py-1 border border-gray-300 rounded hover:bg-gray-50">
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button onClick={() => setConfirming(rev.version)}
                          className="mt-1.5 flex items-center gap-1 text-xs text-blue-600 hover:underline">
                          <RotateCcw size={12} /> Restore to here
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-200 bg-gray-50 rounded-b-xl">
          <p className="text-xs text-gray-500">
            Restoring doesn't erase anything — it adds the older version as a new change, so you
            can always come back to where you are now.
          </p>
        </div>
      </div>
    </div>
  );
}
