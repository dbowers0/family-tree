import { useState } from "react";
import { Sparkles, X, Check, Search, UserPlus, PencilLine, ExternalLink, ShieldQuestion } from "lucide-react";
import * as api from "../lib/api";
import { findSuggestions, dedupeSuggestions, yearOf } from "../lib/matching";
import { fullName, lifespan } from "../lib/model";

const RELATION_LABEL = { parent: "parent", spouse: "spouse", child: "child", sibling: "sibling" };
const FIELD_LABEL = {
  middleName: "middle name", birthDate: "birth date", birthPlace: "birthplace",
  deathDate: "date of death", burialPlace: "resting place", occupation: "occupation",
};

/* When a scan comes back thin, the useful question is "why?" — and until now
   there was no way to tell a tree with no matches from one where every match
   was filtered out. These lines report what the matcher discarded. */
function buildNotes(st, hidden) {
  const n = [];
  const s = (x) => (x === 1 ? "" : "s");
  if (st.uncorroborated) n.push(`${st.uncorroborated} name match${st.uncorroborated === 1 ? "" : "es"} had no relative in common, so they weren't shown — a shared name on its own isn't evidence.`);
  if (st.alreadyMine) n.push(`${st.alreadyMine} relative${s(st.alreadyMine)} looked like someone already in your tree.`);
  if (st.siblingNoParents) n.push(`Siblings were skipped for ${st.siblingNoParents} person${st.siblingNoParents === 1 ? "" : "s"} whose parents aren't in your tree yet — siblings attach through shared parents, so add a parent and scan again.`);
  if (st.parentSlotsFull) n.push(`Parents were skipped for ${st.parentSlotsFull} person${st.parentSlotsFull === 1 ? "" : "s"} who already has two.`);
  if (hidden) n.push(`${hidden} suggestion${s(hidden)} you dismissed before ${hidden === 1 ? "was" : "were"} left out.`);
  return n;
}

export default function SuggestionsModal({ tree, onClose, onApply }) {
  const [phase, setPhase] = useState("idle");     // idle | scanning | done
  const [status, setStatus] = useState("");
  const [items, setItems] = useState([]);
  const [notes, setNotes] = useState([]);
  const [err, setErr] = useState("");
  const [busyKey, setBusyKey] = useState(null);

  const keyOf = (s) => `${s.anchorId}:${s.sourceTreeId}:${s.subjectPersonId}:${s.kind}`;

  const scan = async () => {
    setPhase("scanning"); setErr(""); setItems([]); setNotes([]);
    try {
      // 1) what surnames + years does my tree contain?
      const probes = [];
      const seen = new Set();
      for (const p of Object.values(tree.people ?? {})) {
        const last = (p.lastName || "").trim().toLowerCase();
        if (!last) continue;
        const year = yearOf(p.birthDate);
        const k = `${last}:${year ?? ""}`;
        if (seen.has(k)) continue;
        seen.add(k);
        probes.push({ last, year });
      }
      if (!probes.length) {
        setStatus("Nobody in this tree has a surname yet, so there's nothing to match on.");
        setPhase("done"); return;
      }

      setStatus("Looking for public trees with overlapping names…");
      const candidates = await api.findCandidateTrees(probes, 5, tree.id);

      if (!candidates.length) {
        setStatus("No public trees share surnames with this one yet.");
        setPhase("done"); return;
      }

      /* Only "dismissed" is remembered. An accepted suggestion filters itself
         out next time — the person is now in the tree, so the matcher won't
         propose them again. Honouring the accepted rows as well meant that
         undoing an accept (restoring an older version, or just deleting the
         person) left the suggestion permanently suppressed with no way to get
         it back. That is why Pamela's parents never reappeared. */
      const decided = new Set(
        (await api.listSuggestionFeedback(tree.id))
          .filter((f) => f.status === "dismissed")
          .map((f) => `${f.person_id}:${f.source_tree_id}:${f.source_person_id}:${f.kind}`)
      );

      const found = [];
      let hidden = 0;
      const st = {};
      for (const c of candidates) {
        setStatus(`Comparing against "${c.tree_name}"…`);
        try {
          const row = await api.getTree(c.tree_id);
          const theirs = { people: row.data?.people ?? {}, unions: row.data?.unions ?? [] };
          for (const s of findSuggestions(tree, theirs, { treeId: c.tree_id, treeName: c.tree_name }, st)) {
            if (decided.has(keyOf(s))) hidden++; else found.push(s);
          }
        } catch { /* a tree may have gone private mid-scan — skip it */ }
      }

      // the same person often appears in several public trees — collapse again
      // now that every candidate tree's results are in one pile
      const deduped = dedupeSuggestions(found);
      setItems(deduped);
      setNotes(buildNotes(st, hidden));
      setStatus(deduped.length
        ? `${deduped.length} suggestion${deduped.length === 1 ? "" : "s"} from ${candidates.length} public tree${candidates.length === 1 ? "" : "s"}.`
        : `Nothing new to suggest from ${candidates.length} public tree${candidates.length === 1 ? "" : "s"}.`);
      setPhase("done");
    } catch (e) {
      setErr(e.message); setPhase("done");
    }
  };

  const decide = async (s, status) => {
    setBusyKey(keyOf(s));
    try {
      if (status === "accepted") await onApply(s);
      await api.recordSuggestionFeedback(tree.id, s, status);
      setItems((cur) => cur.filter((x) => keyOf(x) !== keyOf(s)));
    } catch (e) { setErr(e.message); }
    setBusyKey(null);
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Find relatives"
        className="bg-white rounded-xl shadow-2xl w-[38rem] max-w-full max-h-[85vh] flex flex-col"
        onMouseDown={(e) => e.stopPropagation()}>

        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-800 flex items-center gap-2">
            <Sparkles size={17} /> Find relatives in public trees
          </h3>
          <button aria-label="Close" onClick={onClose} className="p-2 -m-2 text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {err && <p className="text-sm text-red-600 mb-3">{err}</p>}

          {phase === "idle" && (
            <div className="text-center py-6">
              <Search size={30} className="mx-auto text-gray-300 mb-3" />
              <p className="text-sm text-gray-700 mb-1">Compare this tree against public trees</p>
              <p className="text-xs text-gray-500 max-w-sm mx-auto leading-relaxed mb-4">
                We look for people who appear in both, then suggest the relatives and facts the other
                tree has that you don't. A match is only shown when one of their relatives matches
                too — a name on its own is never enough.
              </p>
              <button onClick={scan}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                Find relatives
              </button>
            </div>
          )}

          {phase === "scanning" && (
            <div className="text-center py-10">
              <Sparkles size={26} className="mx-auto text-blue-400 mb-3 animate-pulse" />
              <p className="text-sm text-gray-600">{status}</p>
            </div>
          )}

          {phase === "done" && (
            <>
              {status && <p className="text-xs text-gray-500 mb-3">{status}</p>}

              {items.map((s) => (
                <div key={keyOf(s)} className="border border-gray-200 rounded-xl p-3.5 mb-2.5">
                  <div className="flex items-start gap-3">
                    <span className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                      s.kind === "relative" ? "bg-emerald-100 text-emerald-700" : "bg-sky-100 text-sky-700"}`}>
                      {s.kind === "relative" ? <UserPlus size={16} /> : <PencilLine size={16} />}
                    </span>

                    <div className="min-w-0 flex-1">
                      {s.kind === "relative" ? (
                        <>
                          <div className="text-sm text-gray-800">
                            Add <b>{fullName(s.person)}</b>
                            {lifespan(s.person) ? <span className="text-gray-500"> ({lifespan(s.person)})</span> : null}
                            {" "}as {s.anchorName}'s <b>{RELATION_LABEL[s.relation]}</b>
                          </div>
                          {s.person.birthPlace && (
                            <div className="text-xs text-gray-500 mt-0.5">Born {s.person.birthPlace}</div>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="text-sm text-gray-800">
                            Fill in <b>{s.anchorName}</b>'s details
                          </div>
                          <ul className="text-xs text-gray-600 mt-1 space-y-0.5">
                            {Object.entries(s.fields).map(([k, v]) => (
                              <li key={k}>{FIELD_LABEL[k] ?? k}: <b>{v}</b></li>
                            ))}
                          </ul>
                        </>
                      )}

                      <div className="text-xs text-gray-500 mt-1.5 flex items-start gap-1">
                        <ShieldQuestion size={12} className="mt-0.5 flex-shrink-0" />
                        <span>
                          Matched because their {s.corroborations.slice(0, 2).join(" and ")} match yours.
                        </span>
                      </div>

                      <div className="text-xs text-gray-400 mt-1 flex items-center gap-1">
                        <ExternalLink size={11} />
                        from <b className="font-medium text-gray-500">{s.sourceTreeName}</b>
                        <span className="ml-auto">{s.confidence}% confident</span>
                      </div>

                      <div className="flex gap-2 mt-2.5">
                        <button disabled={busyKey === keyOf(s)} onClick={() => decide(s, "accepted")}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50">
                          <Check size={13} /> Add to my tree
                        </button>
                        <button disabled={busyKey === keyOf(s)} onClick={() => decide(s, "dismissed")}
                          className="px-3 py-1.5 text-xs border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-600 disabled:opacity-50">
                          Not a match
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}

              {notes.length > 0 && (
                <div className="mt-1 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2.5">
                  <p className="text-xs font-medium text-gray-600 mb-1">What was filtered out</p>
                  <ul className="text-xs text-gray-500 space-y-1 list-disc pl-4 leading-relaxed">
                    {notes.map((n, i) => <li key={i}>{n}</li>)}
                  </ul>
                </div>
              )}

              <button onClick={scan} className="text-xs text-blue-600 hover:underline mt-2">Scan again</button>
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-200 bg-gray-50 rounded-b-xl">
          <p className="text-xs text-gray-500">
            Nothing is added until you accept it, and everything you accept lands in change history —
            so it can be undone like any other edit. Public trees can contain mistakes; each suggestion
            shows which tree it came from.
          </p>
        </div>
      </div>
    </div>
  );
}
