import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2, Pencil, Copy, Upload, Users, LogOut, Share2, Globe, Search, Settings as SettingsIcon } from "lucide-react";
import { supabase } from "../lib/supabase";
import * as api from "../lib/api";
import { buildSampleTreeData, emptyTreeData } from "../lib/model";

export default function Home({ user }) {
  const [trees, setTrees] = useState(null);
  const [err, setErr] = useState("");
  const [renaming, setRenaming] = useState(null);
  const [name, setName] = useState("");
  const fileRef = useRef();
  const navigate = useNavigate();

  const [pubQuery, setPubQuery] = useState("");
  const [pubResults, setPubResults] = useState(null);
  const [pubBusy, setPubBusy] = useState(false);

  const load = () => api.listTrees().then(setTrees).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  /* Search people across every public tree (debounced). */
  useEffect(() => {
    const q = pubQuery.trim();
    if (q.length < 2) { setPubResults(null); return; }
    setPubBusy(true);
    const t = setTimeout(() => {
      api.searchPublicPeople(q)
        .then((r) => setPubResults(r))
        .catch((e) => setErr(e.message))
        .finally(() => setPubBusy(false));
    }, 350);
    return () => clearTimeout(t);
  }, [pubQuery]);

  const createTree = async (data, treeName) => {
    try {
      const row = await api.createTree(treeName, data);
      navigate(`/tree/${row.id}`);
    } catch (e) { setErr(e.message); }
  };

  const duplicate = async (t) => {
    try { await api.createTree(t.name + " (copy)", t.data); load(); }
    catch (e) { setErr(e.message); }
  };

  const remove = async (t) => {
    if (!window.confirm(`Delete "${t.name}"? This cannot be undone.`)) return;
    try { await api.deleteTree(t.id); load(); } catch (e) { setErr(e.message); }
  };

  const rename = async (t) => {
    setRenaming(null);
    if (!name.trim() || name === t.name) return;
    try { await api.renameTree(t.id, name.trim()); load(); } catch (e) { setErr(e.message); }
  };

  const importFile = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const parsed = JSON.parse(r.result);
        const data = { people: parsed.people ?? {}, unions: parsed.unions ?? [] };
        if (!data.people || !Array.isArray(data.unions)) throw new Error();
        await createTree(data, parsed.name || "Imported tree");
      } catch { window.alert("Invalid tree file."); }
    };
    r.readAsText(f); e.target.value = "";
  };

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <div className="flex items-center gap-2.5">
              <img src="/favicon.svg" alt="" className="w-8 h-8" />
              <h1 className="text-2xl font-bold text-gray-800 tracking-tight">Stemmatix</h1>
            </div>
            <p className="text-sm text-gray-500 mt-1.5">Your family trees · signed in as {user.email}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => fileRef.current.click()} className="flex items-center gap-1.5 px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">
              <Upload size={15} /> Import
            </button>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={importFile} />
            <button onClick={() => createTree(emptyTreeData(), "New Family Tree")} className="flex items-center gap-1.5 px-3 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">
              <Plus size={15} /> New tree
            </button>
            <button aria-label="Settings" title="Settings" onClick={() => navigate("/settings")} className="p-2 text-gray-400 hover:text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
              <SettingsIcon size={15} />
            </button>
            <button aria-label="Sign out" title="Sign out" onClick={() => supabase.auth.signOut()} className="p-2 text-gray-400 hover:text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
              <LogOut size={15} />
            </button>
          </div>
        </div>

        {err && <p className="text-sm text-red-600 mb-4">{err}</p>}

        {trees === null ? (
          <div className="text-center text-gray-500 py-16">Loading…</div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {trees.map((t) => {
              const mine = t.owner_id === user.id;
              return (
                <div key={t.id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between hover:shadow-md transition-shadow">
                  <div className="flex items-center gap-3 cursor-pointer flex-1" onClick={() => renaming !== t.id && navigate(`/tree/${t.id}`)}>
                    <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center"><Users size={20} /></div>
                    {renaming === t.id ? (
                      <input value={name} autoFocus onChange={(e) => setName(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => { if (e.key === "Enter") rename(t); if (e.key === "Escape") setRenaming(null); }}
                        onBlur={() => rename(t)}
                        className="border border-blue-400 rounded px-2 py-1 text-sm" />
                    ) : (
                      <div>
                        <div className="font-semibold text-gray-800 flex items-center gap-2">
                          {t.name}
                          {/* "Shared with you" means someone invited you by email — not
                              simply that the tree is public and you found it. */}
                          {!mine && t.visibility !== "public" && <span className="flex items-center gap-1 text-xs font-normal text-blue-600 bg-blue-50 rounded-full px-2 py-0.5"><Share2 size={10} /> Shared with you</span>}
                          {t.visibility === "public" && <span className="flex items-center gap-1 text-xs font-normal text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5"><Globe size={10} /> Public</span>}
                        </div>
                        <div className="text-xs text-gray-500">
                          {Object.keys(t.data?.people ?? {}).length} people · updated {new Date(t.updated_at).toLocaleDateString()}
                        </div>
                      </div>
                    )}
                  </div>
                  {mine && (
                    <div className="flex gap-1">
                      <button aria-label="Rename tree" title="Rename" onClick={() => { setRenaming(t.id); setName(t.name); }} className="p-2 text-gray-400 hover:text-blue-600 rounded-lg hover:bg-gray-100"><Pencil size={15} /></button>
                      <button aria-label="Duplicate tree" title="Duplicate" onClick={() => duplicate(t)} className="p-2 text-gray-400 hover:text-blue-600 rounded-lg hover:bg-gray-100"><Copy size={15} /></button>
                      <button aria-label="Delete tree" title="Delete" onClick={() => remove(t)} className="p-2 text-gray-400 hover:text-red-600 rounded-lg hover:bg-gray-100"><Trash2 size={15} /></button>
                    </div>
                  )}
                </div>
              );
            })}
            {trees.length === 0 && (
              <div className="text-center py-16">
                <p className="text-gray-500 mb-4">No trees yet.</p>
                <div className="flex justify-center gap-2">
                  <button onClick={() => createTree(emptyTreeData(), "New Family Tree")} className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">Create your first tree</button>
                  <button onClick={() => createTree(buildSampleTreeData(), "Sample Family")} className="px-4 py-2 text-sm bg-white border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">Try the sample tree</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Explore public trees */}
        <div className="mt-10 pt-6 border-t border-gray-200">
          <h2 className="text-sm font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
            <Globe size={15} /> Explore public trees
          </h2>
          <p className="text-xs text-gray-500 mb-3">
            Search people in family trees other members have made public — you might find a branch of your own.
          </p>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              aria-label="Search public trees"
              value={pubQuery}
              onChange={(e) => setPubQuery(e.target.value)}
              placeholder="Search by name, e.g. Marion Crawford"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
            />
          </div>

          {pubBusy && <p className="text-xs text-gray-500 mt-2">Searching…</p>}

          {pubResults && !pubBusy && (
            pubResults.length === 0 ? (
              <p className="text-sm text-gray-500 mt-3">
                Nobody by that name in a public tree yet.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-2">
                {pubResults.map((r) => (
                  <button
                    key={`${r.tree_id}:${r.person_id}`}
                    onClick={() => navigate(`/tree/${r.tree_id}?p=${r.person_id}`)}
                    className="bg-white border border-gray-200 rounded-lg px-3 py-2.5 text-left hover:border-blue-300 hover:shadow-sm transition">
                    <div className="text-sm font-medium text-gray-800">
                      {[r.first_name, r.last_name].filter(Boolean).join(" ") || "Unnamed"}
                      {(r.birth_date || r.death_date) && (
                        <span className="font-normal text-gray-500">
                          {" "}· {(r.birth_date || "").slice(0, 4)}{r.death_date ? `–${r.death_date.slice(0, 4)}` : ""}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500">
                      {r.birth_place ? `${r.birth_place} · ` : ""}in <b className="font-medium text-gray-600">{r.tree_name}</b> · {r.people_count} people
                    </div>
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
