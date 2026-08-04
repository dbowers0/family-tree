import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2, Pencil, Copy, Upload, Users, LogOut, Share2, Globe, Search, MapPin, Settings as SettingsIcon, ArrowRight, Sparkles, X, KeyRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import * as api from "../lib/api";
import { buildSampleTreeData, emptyTreeData, fullName } from "../lib/model";
import { Avatar } from "./ui";

export default function Home({ user }) {
  const [trees, setTrees] = useState(null);
  const [profile, setProfile] = useState(undefined); // undefined = loading, null = none yet
  const [err, setErr] = useState("");
  const [renaming, setRenaming] = useState(null);
  const [name, setName] = useState("");
  const fileRef = useRef();
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState({});   // treeId -> waiting access requests
  const navigate = useNavigate();

  const [pubQuery, setPubQuery] = useState("");
  const [pubResults, setPubResults] = useState(null);   // people matches
  const [pubBusy, setPubBusy] = useState(false);
  const [browse, setBrowse] = useState(null);           // public tree directory
  const [browseSort, setBrowseSort] = useState("updated");
  const [browseBusy, setBrowseBusy] = useState(false);
  const [browseOffset, setBrowseOffset] = useState(0);
  const PAGE = 12;

  const load = () => api.listTrees().then(setTrees).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    api.getMyProfile(user).then((row) => setProfile(row ?? null)).catch(() => setProfile(null));
  }, [user]);

  /* Owners would otherwise only discover a request by opening settings for a
     reason they don't yet have. One call covers every tree they own. */
  useEffect(() => { api.pendingRequestCounts().then(setPending).catch(() => setPending({})); }, []);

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

  /* The tree directory. The same box filters trees by name/surname, so both
     "browse what's here" and "find my family" work from one input. */
  const loadBrowse = (offset = 0, append = false) => {
    setBrowseBusy(true);
    api.browsePublicTrees({ query: pubQuery.trim(), sort: browseSort, limit: PAGE, offset })
      .then((rows) => {
        setBrowse((cur) => (append && cur ? [...cur, ...rows] : rows));
        setBrowseOffset(offset);
      })
      .catch((e) => setErr(e.message))
      .finally(() => setBrowseBusy(false));
  };

  useEffect(() => {
    const t = setTimeout(() => loadBrowse(0, false), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubQuery, browseSort]);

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

  /* Checks the parsed file, not the defaulted copy. The previous version
     applied `?? {}` first and then tested the result, so the guard could never
     fail and any JSON at all became an empty tree named "Imported tree". */
  const importFile = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const parsed = JSON.parse(r.result);
        const ok = parsed && typeof parsed.people === "object" && parsed.people !== null
          && !Array.isArray(parsed.people) && Array.isArray(parsed.unions);
        if (!ok) throw new Error();
        setCreating(false);
        await createTree({ people: parsed.people, unions: parsed.unions },
                         parsed.name || "Restored tree");
      } catch {
        window.alert("That doesn't look like a Stemmatix backup. Use a file saved from a tree's settings → Backup & import → Export.");
      }
    };
    r.readAsText(f); e.target.value = "";
  };

  return (
    <div className="min-h-screen bg-gray-100 px-4 py-6 sm:p-8">
      <div className="max-w-3xl mx-auto">
        {/* Two rows on a phone, one on a desktop. Four controls plus an email
            never fitted across a narrow screen, and shrinking them just made
            everything hard to tap. Account controls stay as icons beside the
            title; the two actions get a full-width row of their own. */}
        <div className="mb-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <img src="/favicon.svg" alt="" className="w-8 h-8 flex-shrink-0" />
                <h1 className="text-2xl font-bold text-gray-800 tracking-tight">Stemmatix</h1>
              </div>
              <p className="text-sm text-gray-500 mt-1.5 truncate">
                Your family trees · <span className="text-gray-400">{user.email}</span>
              </p>
            </div>
            <div className="flex gap-2 flex-shrink-0">
              <button aria-label="Settings" title="Settings" onClick={() => navigate("/settings")}
                className="p-2.5 text-gray-400 hover:text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
                <SettingsIcon size={16} />
              </button>
              <button aria-label="Sign out" title="Sign out" onClick={() => supabase.auth.signOut()}
                className="p-2.5 text-gray-400 hover:text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50">
                <LogOut size={16} />
              </button>
            </div>
          </div>

          <div className="flex gap-2 mt-4 sm:mt-3">
            <button onClick={() => setCreating(true)}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700">
              <Plus size={16} /> New tree
            </button>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={importFile} />
          </div>
        </div>

        {/* You, at the top of your own page. The profile isn't tied to any one
            tree — it's the account-level thing every tree draws from — so it
            belongs here rather than behind a gear icon. Two shapes: a prompt
            while it's empty, a quiet identity card once it isn't. */}
        {profile !== undefined && (
          profile === null || !(profile.first_name || profile.last_name) ? (
            <button onClick={() => navigate("/profile")}
              className="w-full text-left mb-6 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 p-5 hover:from-blue-100 hover:to-indigo-100 transition-colors group">
              <div className="flex items-center gap-4">
                <span className="w-12 h-12 rounded-full bg-white/80 border border-blue-200 flex items-center justify-center text-blue-600 flex-shrink-0">
                  <Sparkles size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-gray-800">Set up your profile</div>
                  <div className="text-xs text-gray-600 mt-0.5 leading-relaxed">
                    Add your details once and every tree you're part of shows them — no more relatives
                    keeping their own outdated copy of you.
                  </div>
                </div>
                <ArrowRight size={18} className="text-blue-500 flex-shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>
          ) : (
            <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-5 flex items-center gap-4">
              <Avatar p={{ firstName: profile.first_name, lastName: profile.last_name, photo: profile.photo }}
                size={52} text="text-lg" />
              <div className="min-w-0 flex-1">
                <div className="text-base font-semibold text-gray-800 truncate">
                  {fullName({ firstName: profile.first_name, lastName: profile.last_name })}
                </div>
                <div className="text-xs text-gray-500 truncate mt-0.5">
                  {[profile.occupation, user.email].filter(Boolean).join(" · ")}
                </div>
              </div>
              <button onClick={() => navigate("/profile")}
                className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 flex-shrink-0">
                <Pencil size={14} /> Edit profile
              </button>
            </div>
          )
        )}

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
                          {mine && pending[t.id] > 0 && (
                            <button onClick={(e) => { e.stopPropagation(); navigate(`/tree/${t.id}/settings`); }}
                              title="Someone is asking for access"
                              className="flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-100 border border-amber-200 rounded-full px-2 py-0.5 hover:bg-amber-200">
                              <KeyRound size={10} /> {pending[t.id]} waiting
                            </button>
                          )}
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
                  <button onClick={() => setCreating(true)} className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">Create your first tree</button>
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
            Family trees other members have made public. Search a surname to see whether your family is already here.
          </p>

          <div className="flex gap-2 mb-3">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                aria-label="Search public trees"
                value={pubQuery}
                onChange={(e) => setPubQuery(e.target.value)}
                placeholder="Search a surname or tree name…"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
              />
            </div>
            <select
              aria-label="Sort public trees"
              value={browseSort}
              onChange={(e) => setBrowseSort(e.target.value)}
              className="px-2 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400">
              <option value="updated">Recently updated</option>
              <option value="largest">Largest</option>
              <option value="newest">Newest</option>
            </select>
          </div>

          {/* People matches — only while actively searching */}
          {pubResults && pubResults.length > 0 && (
            <div className="mb-5">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                People named "{pubQuery.trim()}"
              </h3>
              <div className="grid grid-cols-1 gap-2">
                {pubResults.slice(0, 6).map((r) => (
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
                      {r.birth_place ? `${r.birth_place} · ` : ""}in <b className="font-medium text-gray-600">{r.tree_name}</b>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* The tree directory */}
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
            {pubQuery.trim() ? "Matching trees" : "Trees to explore"}
          </h3>

          {browse === null && browseBusy ? (
            <p className="text-sm text-gray-500 py-4">Loading…</p>
          ) : browse && browse.length === 0 ? (
            <p className="text-sm text-gray-500 py-4">
              {pubQuery.trim()
                ? `No public trees match "${pubQuery.trim()}" yet.`
                : "No public trees yet — be the first to publish one from a tree's settings."}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(browse ?? []).map((t) => (
                  <button
                    key={t.tree_id}
                    onClick={() => navigate(`/tree/${t.tree_id}`)}
                    className="bg-white border border-gray-200 rounded-xl p-4 text-left hover:border-blue-300 hover:shadow-md transition">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center flex-shrink-0">
                        <Globe size={17} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-gray-800 truncate">{t.tree_name}</div>
                        <div className="text-xs text-gray-500">
                          {t.people_count} people
                          {t.earliest && t.latest && t.earliest !== t.latest ? ` · ${t.earliest}–${t.latest}` : ""}
                        </div>

                        {t.surnames?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {t.surnames.map((n) => (
                              <span key={n} className="text-[11px] font-medium text-gray-700 bg-gray-100 rounded px-1.5 py-0.5">{n}</span>
                            ))}
                          </div>
                        )}

                        {t.places?.length > 0 && (
                          <div className="flex items-start gap-1 mt-1.5 text-xs text-gray-500">
                            <MapPin size={11} className="mt-0.5 flex-shrink-0" />
                            <span className="truncate">{t.places.join(" · ")}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              {browse && browse.length > 0 && browse.length < (browse[0]?.total_count ?? 0) && (
                <button
                  onClick={() => loadBrowse(browseOffset + PAGE, true)}
                  disabled={browseBusy}
                  className="w-full mt-3 px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
                  {browseBusy ? "Loading…" : `Show more (${browse[0].total_count - browse.length} left)`}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Starting a tree from a backup is still starting a tree, so the choice
          belongs inside New tree rather than beside it as a rival button. It
          also gives the restore option room to say what file it wants, which
          a toolbar button never could. */}
      {creating && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onMouseDown={() => setCreating(false)}>
          <div className="bg-white w-full sm:w-[26rem] rounded-t-2xl sm:rounded-2xl shadow-2xl p-5"
            onMouseDown={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-semibold text-gray-800">New tree</h3>
              <button aria-label="Close" onClick={() => setCreating(false)}
                className="p-2 -m-2 text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <p className="text-xs text-gray-500 mb-4">How would you like to start?</p>

            <button onClick={() => { setCreating(false); createTree(emptyTreeData(), "New Family Tree"); }}
              className="w-full text-left flex items-start gap-3 rounded-xl border border-gray-200 hover:border-blue-300 hover:bg-blue-50 p-3.5 mb-2">
              <span className="w-9 h-9 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0">
                <Plus size={17} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-800">Start from scratch</span>
                <span className="block text-xs text-gray-500 leading-relaxed">An empty tree — add yourself, then work outwards.</span>
              </span>
            </button>

            <button onClick={() => { setCreating(false); createTree(buildSampleTreeData(), "Sample Family"); }}
              className="w-full text-left flex items-start gap-3 rounded-xl border border-gray-200 hover:border-blue-300 hover:bg-blue-50 p-3.5 mb-2">
              <span className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                <Users size={17} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-800">Try a sample family</span>
                <span className="block text-xs text-gray-500 leading-relaxed">A filled-in tree to explore before committing your own.</span>
              </span>
            </button>

            <button onClick={() => fileRef.current.click()}
              className="w-full text-left flex items-start gap-3 rounded-xl border border-gray-200 hover:border-blue-300 hover:bg-blue-50 p-3.5">
              <span className="w-9 h-9 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center flex-shrink-0">
                <Upload size={17} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-800">Restore from a backup</span>
                <span className="block text-xs text-gray-500 leading-relaxed">
                  A .json file exported from a tree's settings. Not GEDCOM — that isn't supported yet.
                </span>
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
