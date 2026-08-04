import { useState, useMemo, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import {
  Plus, Trash2, ChevronLeft, Users,
  Maximize2, ChevronDown, ChevronUp, Settings as SettingsIcon, Eye, Search, X, Network, Focus, History, GitCompareArrows, Sparkles, MessagesSquare,
} from "lucide-react";
import * as api from "../lib/api";
import { supabase } from "../lib/supabase";
import { buildLayout, focusSubset, CW, CH } from "../lib/layout";
import { diffTree } from "../lib/ops";
import { findRelationship } from "../lib/relationship";
import { uid, newPerson, fullName, lifespan, countDescendants, blankPersonForm } from "../lib/model";
import { Avatar, ringColor, Modal, PersonModalForm, AddChildForm, AddParentsForm, PersonChipButton } from "./ui";
import PersonPage from "./PersonPage";
import HistoryModal from "./HistoryModal";
import SuggestionsModal from "./SuggestionsModal";
import RequestAccess from "./RequestAccess";

/* One row in the mobile actions sheet: icon, name, and a one-line description
   so every action explains itself. `active` highlights the current view mode. */
const SheetRow = ({ icon: Icon, label, desc, active, onClick }) => (
  <button onClick={onClick}
    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left active:bg-gray-100 ${active ? "bg-blue-50" : "hover:bg-gray-50"}`}>
    <span className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${active ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}>
      <Icon size={18} />
    </span>
    <span className="min-w-0">
      <span className={`block text-sm font-semibold ${active ? "text-blue-700" : "text-gray-800"}`}>{label}</span>
      {desc && <span className="block text-xs text-gray-500 leading-snug">{desc}</span>}
    </span>
    {active && <span className="ml-auto text-[10px] font-semibold text-blue-700 bg-blue-100 rounded-full px-2 py-0.5 flex-shrink-0">Current</span>}
  </button>
);

/* Every toolbar control shares one shape — same height, same radius, same
   border — so the row reads as a set rather than a pile of odd sizes. */
const TB = "flex items-center gap-1.5 h-9 px-3 text-sm rounded-lg border whitespace-nowrap shrink-0";
const TB_PLAIN = `${TB} text-gray-600 border-gray-300 bg-white hover:bg-gray-50`;

const SheetHeading = ({ children }) => (
  <div className="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{children}</div>
);

export default function TreeView({ user }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tree, setTree] = useState(null); // {id, name, owner_id, people, unions}
  const [role, setRole] = useState(null); // owner | editor | viewer
  const [loadError, setLoadError] = useState("");
  const [saveState, setSaveState] = useState("saved"); // saved | saving | error
  /* The indicator only exists around an actual save: "Saving…" while in
     flight, "Saved" for a moment as confirmation, then nothing. A permanent
     "Saved" is furniture — it was on screen before the first edit was ever
     made. Errors stay visible until resolved; that's the state that matters. */
  const [showSaved, setShowSaved] = useState(false);
  const prevSaveRef = useRef("saved");
  useEffect(() => {
    const was = prevSaveRef.current;
    prevSaveRef.current = saveState;
    if (was === "saving" && saveState === "saved") {
      setShowSaved(true);
      const t = setTimeout(() => setShowSaved(false), 2000);
      return () => clearTimeout(t);
    }
  }, [saveState]);
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [view, setView] = useState({ x: 30, y: 20, z: 0.9 }); // pan + zoom, updated atomically
  const fittedRef = useRef(false);
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; });
  const [modal, setModal] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showSuggest, setShowSuggest] = useState(false);
  const [relMode, setRelMode] = useState(false);
  const [relPick, setRelPick] = useState([]); // up to two person ids
  const [mobileSearch, setMobileSearch] = useState(false); // phone: search takes over the top bar
  const [showMenu, setShowMenu] = useState(false); // phone: "⋯" actions sheet
  const mobileSearchRef = useRef(null);
  const [query, setQuery] = useState("");
  const [focusId, setFocusId] = useState(null);
  const [highlightId, setHighlightId] = useState(null);
  const [mode, setMode] = useState("tree"); // "tree" = whole family | "focus" = one person + immediate family
  const [centerId, setCenterId] = useState(null);
  const [animating, setAnimating] = useState(false);
  const [undoState, setUndoState] = useState(null); // {name, people, unions}
  const [claims, setClaims] = useState([]);         // [{person_id, email}] — members only
  const dragRef = useRef(null);
  const canvasRef = useRef(null);
  const searchInputRef = useRef(null);
  const loadedRef = useRef(false); // suppress autosave on initial load
  const suppressSaveRef = useRef(false); // suppress autosave for server-originated updates
  const saveStateRef = useRef("saved");
  const editSeqRef = useRef(0); // bumps on every local edit; lets async refreshes detect they're stale
  const undoTimerRef = useRef(null);
  const baseRef = useRef(null);   // tree as the server last confirmed it — what we diff against
  const versionRef = useRef(0);   // server version we're in sync with
  const savingRef = useRef(false);
  const treeRef = useRef(null);
  const flushRef = useRef(() => {});
  useEffect(() => { saveStateRef.current = saveState; }, [saveState]);
  useEffect(() => { treeRef.current = tree; });

  const canEdit = role === "owner" || role === "editor";
  // Invited members see documents and history; public visitors see neither.
  const isMember = role !== null && role !== "public";
  const selected = searchParams.get("p");
  const setSelected = (pid) => setSearchParams(pid ? { p: pid } : {}, { replace: false });
  const person = selected && tree ? tree.people[selected] : null;

  /* ---------- load ---------- */
  useEffect(() => {
    loadedRef.current = false;
    setTree(null); setLoadError("");
    (async () => {
      try {
        const row = await api.getTree(id);
        const r = await api.myRole(row, user);
        setRole(r);
        const people = row.data.people ?? {}, unions = row.data.unions ?? [];
        baseRef.current = { name: row.name, people, unions };
        versionRef.current = row.version ?? 0;
        setTree({ id: row.id, name: row.name, owner_id: row.owner_id, visibility: row.visibility ?? "private", people, unions });
      } catch {
        setLoadError(true);
      }
    })();
  }, [id, user]);

  /* Claims are members-only, so this simply returns nothing for a public
     visitor rather than needing a guard. */
  const refreshClaims = () => api.listClaims(id).then(setClaims).catch(() => setClaims([]));
  useEffect(() => { if (isMember) refreshClaims(); else setClaims([]); }, [id, isMember]);

  /* Linking or unlinking changes what the server overlays onto the tree, and
     the copy in the browser was fetched under the old arrangement. Re-read it
     so an unlink shows the tree's own details again immediately instead of
     leaving the profile's on screen until a reload.

     The overlay is applied on read and never written, so the tree's original
     values were preserved the whole time the link existed — unlinking restores
     them rather than recovering them. */
  const onClaimChange = async () => {
    await refreshClaims();
    try {
      const row = await api.getTree(id);
      const people = row.data.people ?? {}, unions = row.data.unions ?? [];
      baseRef.current = { name: row.name, people, unions };
      versionRef.current = row.version ?? versionRef.current;
      suppressSaveRef.current = true;
      setTree((t) => (t ? { ...t, name: row.name, people, unions } : t));
    } catch { /* the claim already changed; a stale view is the lesser problem */ }
  };

  /* ---------- collaborative save ----------
     Sends only what changed since the server last confirmed our state. The
     server merges those ops into whatever is current and hands back the
     result, so another editor's work survives instead of being overwritten. */
  const flush = async () => {
    const t = treeRef.current;
    const base = baseRef.current;
    if (!t || !base || !canEdit || savingRef.current) return;

    const ops = diffTree(base, t);
    const renamed = base.name !== t.name;
    if (!ops.length && !renamed) { setSaveState("saved"); return; }

    savingRef.current = true;
    setSaveState("saving");
    const seqAtSave = editSeqRef.current;
    try {
      const res = await api.applyTreeOps(t.id, ops, renamed ? t.name : null);
      versionRef.current = res.version;
      const people = res.data?.people ?? {}, unions = res.data?.unions ?? [];

      if (editSeqRef.current === seqAtSave) {
        // Nothing changed locally during the round trip, so it's safe to adopt
        // the merged server state (which may include someone else's edits).
        baseRef.current = { name: res.name, people, unions };
        suppressSaveRef.current = true;
        setTree((cur) => (cur ? { ...cur, name: res.name, people, unions } : cur));
        setSaveState("saved");
      }
      // If the user kept typing we deliberately keep the old base: the pending
      // autosave will re-diff against it and send the newer delta.
    } catch {
      setSaveState("error");
    } finally {
      savingRef.current = false;
    }
  };
  flushRef.current = flush;

  /* ---------- debounced autosave ---------- */
  useEffect(() => {
    if (!tree || !canEdit) return;
    if (!loadedRef.current) { loadedRef.current = true; return; }
    if (suppressSaveRef.current) { suppressSaveRef.current = false; return; } // change came from the server
    setSaveState("saving");
    const t = setTimeout(() => flushRef.current(), 800);
    return () => clearTimeout(t);
  }, [tree, canEdit]);

  /* ---------- live updates from other editors ----------
     Realtime tells us the moment someone else saves. If we have unsaved work
     of our own we push it first and let the server merge, rather than trying
     to reconcile two states in the browser. */
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`tree:${id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "trees", filter: `id=eq.${id}` },
        async (payload) => {
          const row = payload.new;
          if (!row || row.version === versionRef.current) return; // our own write
          if (savingRef.current) return;                          // in flight; it'll reconcile
          if (saveStateRef.current !== "saved") { flushRef.current(); return; }

          let people = row.data?.people, unions = row.data?.unions;
          if (!people) {                       // payload too large to inline — fetch it
            try {
              const full = await api.getTree(id);
              people = full.data?.people ?? {};
              unions = full.data?.unions ?? [];
            } catch { return; }
          }
          versionRef.current = row.version;
          baseRef.current = { name: row.name, people, unions: unions ?? [] };
          suppressSaveRef.current = true;
          setTree((t) => (t ? { ...t, name: row.name, people, unions: unions ?? [] } : t));
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [id]);

  const updateTree = (fn) => { if (canEdit) { editSeqRef.current++; setTree((t) => fn(t)); } };

  /* ---------- refresh when the tab regains focus ----------
     Kills the stale-tab hazard: if someone else edited the tree while this
     tab was in the background, pull their version before we can overwrite it.
     Skipped when local edits are still unsaved. */
  useEffect(() => {
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      if (!loadedRef.current) return;
      if (saveStateRef.current !== "saved") return; // don't clobber unsaved local edits
      const seqAtFetch = editSeqRef.current;
      try {
        const row = await api.getTree(id);
        setTree((t) => {
          if (!t) return t;
          if (editSeqRef.current !== seqAtFetch) return t; // user edited while we fetched — stand down
          const people = row.data.people ?? {}, unions = row.data.unions ?? [];
          versionRef.current = row.version ?? versionRef.current;
          baseRef.current = { name: row.name, people, unions };
          const local = JSON.stringify({ n: t.name, p: t.people, u: t.unions });
          const remote = JSON.stringify({ n: row.name, p: people, u: unions });
          if (local === remote) return t;
          suppressSaveRef.current = true; // server-originated: don't save it back
          return { ...t, name: row.name, people, unions };
        });
      } catch { /* offline or revoked — the next edit will surface an error */ }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id]);

  const layout = useMemo(() => {
    if (!tree) return null;
    if (mode === "focus" && centerId && tree.people[centerId]) {
      return buildLayout(focusSubset(tree, centerId), new Set());
    }
    return buildLayout(tree, collapsed);
  }, [tree, collapsed, mode, centerId]);

  /* ---------- pan & zoom ---------- */
  const ZMIN = 0.15, ZMAX = 2.5;

  // zoom keeping the given canvas point fixed (maps-style)
  const zoomAt = (cx, cy, factor) =>
    setView((v) => {
      const z = Math.min(ZMAX, Math.max(ZMIN, v.z * factor));
      const wx = (cx - v.x) / v.z, wy = (cy - v.y) / v.z;
      return { z, x: cx - wx * z, y: cy - wy * z };
    });

  const fitView = () => {
    const el = canvasRef.current; if (!el || !layout) return;
    const r = el.getBoundingClientRect();
    // On phones a wide tree "fits" at an unreadably tiny zoom, stranded in the
    // middle of the screen. Enforce a readable floor and anchor near the top —
    // panning sideways beats squinting.
    const floor = r.width < 640 ? 0.45 : ZMIN;
    // Focus shows a handful of cards. Capping at 100% left them marooned in a
    // sea of empty canvas, so let a small layout grow to fill the space.
    const ceiling = mode === "focus" ? 1.3 : 1;
    const fitZ = Math.min(r.width / layout.w, r.height / layout.h, ceiling);
    const z = Math.min(ZMAX, Math.max(floor, fitZ));
    const fitsVertically = layout.h * z <= r.height;
    setView({
      z,
      x: (r.width - layout.w * z) / 2, // wider than screen -> centered, pan for the rest
      // centre the focus view; keep the whole tree anchored nearer the top
      y: fitsVertically ? Math.max(16, (r.height - layout.h * z) / (mode === "focus" ? 2 : 3)) : 16,
    });
  };

  // fit once each time a tree opens
  useEffect(() => { fittedRef.current = false; mobileInitRef.current = false; }, [id]);

  /* Phones open in Focus mode: one person and their immediate family is
     readable on a small screen, where the whole tree is a sea of tiny cards.
     The Menu offers "Whole tree" for anyone who wants the full picture. */
  const mobileInitRef = useRef(false);
  useEffect(() => {
    if (mobileInitRef.current || !tree) return;
    if (Object.keys(tree.people).length === 0) return;
    mobileInitRef.current = true;
    if (window.innerWidth < 640) enterFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree]);
  useEffect(() => {
    if (!fittedRef.current && layout && !person && canvasRef.current) {
      fitView();
      fittedRef.current = true;
    }
  });

  useEffect(() => {
    const el = canvasRef.current; if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY > 0 ? 0.9 : 1.1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [selected, tree === null]);

  // touch: one finger pans, two fingers pinch-zoom (anchored at the pinch midpoint)
  useEffect(() => {
    const el = canvasRef.current; if (!el) return;
    let touch = null;
    const start = (e) => {
      const ts = e.touches;
      if (ts.length === 1) {
        const v = viewRef.current;
        touch = { mode: "pan", sx: ts[0].clientX, sy: ts[0].clientY, px: v.x, py: v.y };
      } else if (ts.length === 2) {
        const rect = el.getBoundingClientRect();
        const mx = (ts[0].clientX + ts[1].clientX) / 2 - rect.left;
        const my = (ts[0].clientY + ts[1].clientY) / 2 - rect.top;
        const d = Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
        const v = viewRef.current;
        touch = { mode: "pinch", d0: d || 1, z0: v.z, wx: (mx - v.x) / v.z, wy: (my - v.y) / v.z };
      }
    };
    const move = (e) => {
      if (!touch) return;
      e.preventDefault();
      const ts = e.touches;
      if (touch.mode === "pan" && ts.length === 1) {
        const t = touch;
        setView((v) => ({ ...v, x: t.px + ts[0].clientX - t.sx, y: t.py + ts[0].clientY - t.sy }));
      } else if (touch.mode === "pinch" && ts.length === 2) {
        const rect = el.getBoundingClientRect();
        const mx = (ts[0].clientX + ts[1].clientX) / 2 - rect.left;
        const my = (ts[0].clientY + ts[1].clientY) / 2 - rect.top;
        const d = Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
        const z = Math.min(ZMAX, Math.max(ZMIN, touch.z0 * (d / touch.d0)));
        setView({ z, x: mx - touch.wx * z, y: my - touch.wy * z });
      }
    };
    const end = (e) => { if (e.touches.length === 0) touch = null; else start(e); };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [selected, tree === null]);

  const onMouseDown = (e) => { dragRef.current = { sx: e.clientX, sy: e.clientY, px: view.x, py: view.y }; };
  const onMouseMove = (e) => {
    const d = dragRef.current; if (!d) return;
    setView((v) => ({ ...v, x: d.px + (e.clientX - d.sx), y: d.py + (e.clientY - d.sy) }));
  };
  const onMouseUp = () => { dragRef.current = null; };

  const toggleCollapse = (pid) => setCollapsed((s) => { const n = new Set(s); n.has(pid) ? n.delete(pid) : n.add(pid); return n; });

  /* ---------- focus mode ---------- */
  const enterFocus = () => {
    const target =
      (centerId && tree.people[centerId] && centerId) ||
      (selected && tree.people[selected] && selected) ||
      layout?.nodes.find((n) => n.anchor)?.id ||
      Object.keys(tree.people)[0];
    if (!target) return;
    setCenterId(target);
    setMode("focus");
  };

  // refit + animate whenever the view mode or focus person changes
  useEffect(() => {
    if (!tree) return;
    fitView();
    setAnimating(true);
    const t = setTimeout(() => setAnimating(false), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, centerId]);

  /* ---------- relationship finder ---------- */
  const relResult = useMemo(() => {
    if (!tree || relPick.length !== 2) return null;
    return findRelationship(tree, relPick[0], relPick[1]);
  }, [tree, relPick]);

  // people sitting on the line between the two picks and their common ancestor
  const relPath = useMemo(() => {
    const s = new Set();
    for (const id of [...(relResult?.chainA ?? []), ...(relResult?.chainB ?? [])]) s.add(id);
    return s;
  }, [relResult]);

  const pickForRelationship = (pid) =>
    setRelPick((cur) =>
      cur.includes(pid) ? cur.filter((x) => x !== pid)
      : cur.length >= 2 ? [cur[1], pid]
      : [...cur, pid]);

  const exitRelMode = () => { setRelMode(false); setRelPick([]); };

  /* Escape backs out of transient mobile/relate UI, nearest layer first. */
  useEffect(() => {
    if (!showMenu && !mobileSearch && !relMode) return;
    const h = (e) => {
      if (e.key !== "Escape") return;
      if (showMenu) setShowMenu(false);
      else if (mobileSearch) { setMobileSearch(false); setQuery(""); }
      else exitRelMode();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showMenu, mobileSearch, relMode]);

  /* ---------- find person ---------- */
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !tree) return [];
    return Object.values(tree.people)
      .filter((p) => fullName(p).toLowerCase().includes(q))
      .sort((a, b) => fullName(a).localeCompare(fullName(b)))
      .slice(0, 8);
  }, [query, tree]);

  const jumpTo = (p) => {
    setQuery("");
    setMobileSearch(false);
    setSelected(null); // leave any profile page, back to the canvas
    if (mode === "focus") { setCenterId(p.id); return; }
    // expand every collapsed ancestor so the person is actually rendered
    setCollapsed((s) => {
      const n = new Set(s);
      let cur = p.id;
      const guard = new Set();
      for (;;) {
        const u = tree.unions.find((x) => x.children.some((c) => c.personId === cur));
        if (!u) break;
        u.partners.forEach((q2) => n.delete(q2));
        const parent = u.partners[0];
        if (!parent || guard.has(parent)) break;
        guard.add(parent);
        cur = parent;
      }
      return n;
    });
    setFocusId(p.id);
  };

  useEffect(() => {
    if (!focusId || !layout || person) return;
    const n = layout.nodes.find((q) => q.id === focusId);
    const el = canvasRef.current;
    setFocusId(null);
    if (!n || !el) return;
    const r = el.getBoundingClientRect();
    const z = Math.min(1, Math.max(0.7, viewRef.current.z));
    setView({ z, x: r.width / 2 - (n.x + CW / 2) * z, y: r.height / 2.5 - n.y * z });
    setHighlightId(n.id);
    setTimeout(() => setHighlightId(null), 2200);
  }, [focusId, layout, person]);

  /* ---------- mutations ---------- */
  const addSpouse = (pid, form) => {
    const sp = newPerson(form);
    updateTree((t) => ({
      ...t,
      people: { ...t.people, [sp.id]: sp },
      unions: [...t.unions, { id: uid(), partners: [pid, sp.id], status: form.status, marriageDate: form.marriageDate, endDate: "", children: [] }],
    }));
    setSelected(sp.id);
  };

  const addChild = (form) => {
    const kid = newPerson(form);
    updateTree((t) => {
      let unions = t.unions;
      if (form.unionId === "__single__") {
        unions = [...unions, { id: uid(), partners: [selected], status: "partner", marriageDate: "", endDate: "", children: [{ personId: kid.id, relation: form.relation }] }];
      } else {
        unions = unions.map((u) => u.id === form.unionId ? { ...u, children: [...u.children, { personId: kid.id, relation: form.relation }] } : u);
      }
      return { ...t, people: { ...t.people, [kid.id]: kid }, unions };
    });
    setSelected(kid.id);
  };

  const addParents = (form) => {
    const created = {};
    const partners = [];
    if (form.p1First || form.p1Last) { const a = newPerson({ firstName: form.p1First, lastName: form.p1Last, gender: "male" }); created[a.id] = a; partners.push(a.id); }
    if (form.p2First || form.p2Last) { const b = newPerson({ firstName: form.p2First, lastName: form.p2Last, gender: "female" }); created[b.id] = b; partners.push(b.id); }
    if (!partners.length) return;
    updateTree((t) => ({
      ...t,
      people: { ...t.people, ...created },
      unions: [...t.unions, { id: uid(), partners, status: partners.length === 2 ? "married" : "partner", marriageDate: "", endDate: "", children: [{ personId: selected, relation: "biological" }] }],
    }));
  };

  const removePerson = (pid) => {
    const name = fullName(tree.people[pid] || {});
    const snapshot = { name, people: tree.people, unions: tree.unions };
    updateTree((t) => {
      const people = { ...t.people }; delete people[pid];
      const unions = t.unions
        .map((u) => ({ ...u, partners: u.partners.filter((q) => q !== pid), children: u.children.filter((c) => c.personId !== pid) }))
        // keep a union only if it still connects people: a couple, or a parent with children
        .filter((u) => u.partners.length === 2 || (u.partners.length === 1 && u.children.length > 0));
      return { ...t, people, unions };
    });
    setSelected(null); setModal(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoState(snapshot);
    undoTimerRef.current = setTimeout(() => setUndoState(null), 10000);
  };

  const undoRemove = () => {
    if (!undoState) return;
    updateTree((t) => ({ ...t, people: undoState.people, unions: undoState.unions }));
    setUndoState(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  };

  const updatePerson = (pid, fields) => updateTree((t) => ({ ...t, people: { ...t.people, [pid]: { ...t.people[pid], ...fields } } }));
  const updateUnion = (uidX, fields) => updateTree((t) => ({ ...t, unions: t.unions.map((u) => (u.id === uidX ? { ...u, ...fields } : u)) }));

  const handlePhotoUpload = async (personId, blob) => {
    const url = await api.uploadPhoto(tree.id, personId, blob);
    updatePerson(personId, { photo: url });
  };

  const handleGalleryUpload = (personId, photoId, blob) => api.uploadGalleryPhoto(tree.id, personId, photoId, blob);

  const handleRecordUpload = (personId, recordId, file) => api.uploadRecord(tree.id, personId, recordId, file);

  /* Accepting a suggestion is an ordinary edit — same ops, same history.

     Every branch here must produce a link. An earlier version quietly capped a
     parent union at two partners with .slice(0, 2), so accepting a third parent
     added the person and then discarded the connection — leaving a floating
     node with no way to tell that anything had gone wrong. Where a link can't
     be made we now refuse and say why; the modal shows the message. */
  const applySuggestion = async (sug) => {
    if (sug.kind === "field") { updatePerson(sug.anchorId, sug.fields); return; }

    const anchor = sug.anchorId;
    const anchorName = sug.anchorName || "This person";
    const parentUnion = tree.unions.find((u) => u.children?.some((c) => c.personId === anchor));

    // Check attachability against current state before creating anybody.
    if (sug.relation === "parent" && (parentUnion?.partners?.length ?? 0) >= 2) {
      throw new Error(`${anchorName} already has two parents recorded, so there's nowhere to attach this one. Remove one first if this is a correction.`);
    }
    if (sug.relation === "sibling" && !parentUnion) {
      throw new Error(`${anchorName} has no parents in this tree yet, and siblings attach through shared parents. Add a parent first, then scan again.`);
    }

    const p = newPerson({ ...sug.person, id: undefined });
    p.id = uid();

    updateTree((t) => {
      const people = { ...t.people, [p.id]: p };
      let unions = t.unions;
      // re-find on the live copy: updateTree may run against newer state
      const pu = t.unions.find((u) => u.children?.some((c) => c.personId === anchor));

      if (sug.relation === "parent") {
        if (pu && pu.partners.length >= 2) return t;   // filled up under us
        unions = pu
          ? unions.map((u) => u.id === pu.id ? { ...u, partners: [...u.partners, p.id] } : u)
          : [...unions, { id: uid(), partners: [p.id], status: "partner",
              marriageDate: "", endDate: "", children: [{ personId: anchor, relation: "biological" }] }];
      } else if (sug.relation === "spouse") {
        unions = [...unions, { id: uid(), partners: [anchor, p.id], status: "married",
          marriageDate: "", endDate: "", children: [] }];
      } else if (sug.relation === "child") {
        // prefer the union the matcher identified (the right co-parent);
        // "first union with this partner" is only the last resort
        const mine =
          (sug.targetUnionId && t.unions.find((u) => u.id === sug.targetUnionId && u.partners.includes(anchor))) ||
          t.unions.find((u) => u.partners.includes(anchor));
        unions = mine
          ? unions.map((u) => u.id === mine.id
              ? { ...u, children: [...u.children, { personId: p.id, relation: "biological" }] } : u)
          : [...unions, { id: uid(), partners: [anchor], status: "partner", marriageDate: "",
              endDate: "", children: [{ personId: p.id, relation: "biological" }] }];
      } else if (sug.relation === "sibling") {
        if (!pu) return t;   // vanished under us — leave the tree untouched
        unions = unions.map((u) => u.id === pu.id
          ? { ...u, children: [...u.children, { personId: p.id, relation: "biological" }] } : u);
      } else {
        return t;            // unknown relation — better nothing than an orphan
      }
      return { ...t, people, unions };
    });
  };

  /* ---------- render ---------- */
  if (loadError) {
    return (
      <div className="min-h-screen bg-gray-100 flex flex-col items-center justify-center p-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6 max-w-md w-full text-center">
          <h2 className="font-semibold text-gray-800 mb-2">Can't open this tree</h2>
          <p className="text-sm text-gray-600 mb-3">
            Either this tree no longer exists, or it hasn't been shared with{" "}
            <b className="break-all">{user.email}</b> — the account you're signed in with.
          </p>
          <p className="text-xs text-gray-500 mb-5">
            Access is tied to your exact email address. If the person who sent you this link
            shared it with a different email of yours, sign out below and sign back in with that one.
            Otherwise, ask them to open the tree → <b>Share</b> → add <b className="break-all">{user.email}</b>.
          </p>
          {/* The advice above assumes you can reach the owner. Often you can't
              — you followed a link from a cousin. Asking in-app is the route
              that doesn't depend on already knowing someone. */}
          <div className="border-t border-gray-200 pt-4 mb-4">
            <RequestAccess treeId={id} user={user} />
          </div>
          <div className="flex justify-center gap-2">
            <button onClick={() => navigate("/")} className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">My trees</button>
            <button onClick={() => supabase.auth.signOut()} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">Sign out & switch email</button>
          </div>
        </div>
      </div>
    );
  }
  if (!tree || !layout) {
    return <div className="min-h-screen bg-gray-100 flex items-center justify-center text-gray-500">Loading tree…</div>;
  }

  const empty = Object.keys(tree.people).length === 0;

  return (
    <div className="h-screen flex flex-col bg-gray-100 overflow-hidden">
      {/* Toolbar */}
      <div className="bg-white border-b border-gray-200 z-10">

        {/* Phone bar: one fixed row — everything else lives in the ⋯ sheet */}
        <div className="flex sm:hidden items-center gap-1.5 px-2 py-2.5">
          {mobileSearch ? (
            <>
              <Search size={15} className="text-gray-400 flex-shrink-0 ml-1" />
              <input
                ref={mobileSearchRef}
                aria-label="Find person"
                value={query}
                autoFocus
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find person…"
                className="flex-1 min-w-0 py-1.5 text-sm focus:outline-none"
              />
              <button onClick={() => { setMobileSearch(false); setQuery(""); }}
                className="text-sm text-blue-600 px-2 flex-shrink-0">Cancel</button>
            </>
          ) : (
            <>
              <button aria-label="Back to my trees" onClick={() => navigate("/")} className="min-w-[44px] min-h-[44px] -my-1 flex items-center justify-center text-gray-600 flex-shrink-0"><ChevronLeft size={18} /></button>
              {/* iOS Safari won't shrink a bare <input> in flex even with
                  min-w-0 — it forced the page wider than the screen. Wrapping
                  it in a shrinkable div is the reliable fix. */}
              <div className="flex-1 min-w-0">
                {canEdit ? (
                  <input
                    aria-label="Tree name"
                    value={tree.name}
                    onChange={(e) => updateTree((t) => ({ ...t, name: e.target.value }))}
                    className="w-full font-semibold text-[15px] text-gray-800 bg-transparent truncate rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-300"
                  />
                ) : (
                  // Read-only viewers get plain text — a disabled input still
                  // reads as an editable field and invites a pointless tap.
                  <h1 className="w-full font-semibold text-[15px] text-gray-800 truncate px-1 py-0.5">{tree.name}</h1>
                )}
              </div>
              {canEdit ? (
                (saveState !== "saved" || showSaved) && (
                  <span
                    role="status"
                    aria-label={saveState === "saving" ? "Saving" : saveState === "error" ? "Save failed" : "Saved"}
                    title={saveState === "saving" ? "Saving…" : saveState === "error" ? "Save failed — check connection" : "Saved"}
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${
                      saveState === "saving" ? "bg-amber-400 animate-pulse" : saveState === "error" ? "bg-red-500" : "bg-emerald-500"
                    }`}
                  />
                )
              ) : (
                <span title="View only" className="flex-shrink-0 text-amber-600"><Eye size={14} /></span>
              )}
              <button aria-label="Find person" title="Find person" onClick={() => setMobileSearch(true)} className="min-w-[44px] min-h-[44px] -my-1 flex items-center justify-center text-gray-500 flex-shrink-0"><Search size={18} /></button>
              <button onClick={() => setShowMenu(true)}
                className="flex items-center gap-1 px-3 min-h-[40px] text-sm font-medium text-white bg-blue-600 rounded-lg flex-shrink-0 active:bg-blue-700">
                Menu <ChevronDown size={14} />
              </button>
            </>
          )}
        </div>

        {/* Desktop bar */}
        <div className="hidden sm:flex items-center gap-2 px-4 py-2.5 overflow-x-auto [&>*]:shrink-0">
        <button onClick={() => navigate("/")} className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 flex-shrink-0"><ChevronLeft size={17} /><span className="hidden sm:inline">Trees</span></button>
        {canEdit ? (
          <input
            aria-label="Tree name"
            value={tree.name}
            onChange={(e) => updateTree((t) => ({ ...t, name: e.target.value }))}
            className="font-semibold text-gray-800 bg-transparent border border-transparent hover:border-gray-300 focus:border-blue-400 rounded px-2 py-0.5 focus:outline-none min-w-0 w-28 sm:w-64"
          />
        ) : (
          <h1 className="font-semibold text-gray-800 px-2 py-0.5 truncate min-w-0 w-28 sm:w-64">{tree.name}</h1>
        )}
        <span className="text-xs text-gray-500 hidden sm:inline">{Object.keys(tree.people).length} people</span>
        {canEdit ? (
          (saveState !== "saved" || showSaved) && (
            <span role="status" className={`text-xs ${saveState === "error" ? "text-red-500" : "text-gray-500"}`}>
              {saveState === "saving" ? "Saving…" : saveState === "error" ? "Save failed — check connection" : "Saved"}
            </span>
          )
        ) : (
          <span className="flex items-center gap-1 text-xs text-amber-600 bg-amber-50 rounded-full px-2 py-0.5"><Eye size={11} /> View only</span>
        )}
        <div className="relative shrink-0">
          <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            ref={searchInputRef}
            aria-label="Find person"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => setTimeout(() => setQuery(""), 200)}
            placeholder="Find person…"
            className="pl-7 pr-2 h-9 text-sm border border-gray-300 rounded-lg w-40 lg:w-56 focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
        </div>
        <div className="flex-1" />
        {!person && (
          <>
            <div className="flex h-9 shrink-0 rounded-lg border border-gray-300 bg-white overflow-hidden">
              <button onClick={() => setMode("tree")} title="Whole family"
                aria-pressed={mode === "tree"}
                className={`flex items-center gap-1.5 h-full px-3 text-sm ${mode === "tree" ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                <Network size={14} /><span className="hidden sm:inline">Tree</span>
              </button>
              <button onClick={enterFocus} title="One person + immediate family"
                aria-pressed={mode === "focus"}
                className={`flex items-center gap-1.5 h-full px-3 text-sm border-l border-gray-300 ${mode === "focus" ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                <Focus size={14} /><span className="hidden sm:inline">Focus</span>
              </button>
            </div>
            <button title="See how two people are related"
              onClick={() => {
                if (relMode) { exitRelMode(); return; }
                setMode("tree");           // whole family, so anyone is reachable
                setCollapsed(new Set());   // nobody hidden behind a collapsed branch
                setRelMode(true);
              }}
              aria-pressed={relMode}
              className={`${TB} ${relMode ? "bg-violet-600 text-white border-violet-600" : "text-gray-600 border-gray-300 bg-white hover:bg-gray-50"}`}>
              <GitCompareArrows size={14} /><span className="hidden sm:inline">Relate</span>
            </button>
            <button aria-label="Fit tree to screen" title="Fit tree to screen" onClick={fitView} className={TB_PLAIN}><Maximize2 size={14} /><span className="hidden lg:inline">Fit</span></button>
          </>
        )}
        {role === "owner" && (
          <button onClick={() => navigate(`/tree/${id}/settings`)} className={`${TB} text-white bg-blue-600 border-blue-600 hover:bg-blue-700`}><SettingsIcon size={14} /><span className="hidden sm:inline">Settings</span></button>
        )}
        {/* Import and export live in tree settings — rarely used, and the
            toolbar was squeezing the search box to fit them. */}
        {canEdit && <button title="Find relatives in public trees" onClick={() => setShowSuggest(true)} className={TB_PLAIN}><Sparkles size={14} /><span className="hidden lg:inline">Find relatives</span></button>}
        {isMember && <button title="Change history" onClick={() => setShowHistory(true)} className={TB_PLAIN}><History size={14} /><span className="hidden sm:inline">History</span></button>}
        {/* members only — a public visitor shouldn't even see that the family talks here */}
        {isMember && <button title="Family threads" onClick={() => navigate(`/tree/${id}/threads`)} className={TB_PLAIN}><MessagesSquare size={14} /><span className="hidden lg:inline">Threads</span></button>}
        </div>

        {/* Search results — portalled to <body> so neither the phone bar nor the
            desktop bar can clip or stack it behind the canvas. */}
        {query.trim() && (() => {
          const dr = searchInputRef.current?.getBoundingClientRect();
          const mr = mobileSearchRef.current?.getBoundingClientRect();
          const r = dr && dr.width > 0 ? dr : mr; // whichever input is actually visible
          const style = {
            position: "fixed",
            top: (r?.bottom ?? 48) + 6,
            left: Math.max(8, Math.min(r?.left ?? 8, window.innerWidth - 272)),
            zIndex: 100,
          };
          return createPortal(
            results.length > 0 ? (
              <div style={style} className="w-64 bg-white border border-gray-200 rounded-lg shadow-lg max-h-80 overflow-y-auto py-1">
                {results.map((p) => (
                  <PersonChipButton key={p.id} p={p} onClick={() => jumpTo(p)} />
                ))}
              </div>
            ) : (
              <div style={style} className="w-64 bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-sm text-gray-500">
                No one matches "{query.trim()}"
              </div>
            ),
            document.body
          );
        })()}
      </div>

      <div className="flex-1 flex overflow-hidden">
        {person ? (
          <PersonPage key={person.id} person={person} tree={tree}
            canEdit={canEdit}
            onBack={() => setSelected(null)}
            onSelect={setSelected}
            updatePerson={updatePerson}
            updateUnion={updateUnion}
            openModal={setModal}
            onPhotoUpload={handlePhotoUpload}
            onGalleryUpload={handleGalleryUpload}
            onRecordUpload={handleRecordUpload}
            isMember={isMember}
            isOwner={role === "owner"}
            user={user}
            claims={claims}
            onClaimChange={onClaimChange}
          />
        ) : (
          <div ref={canvasRef} style={{ touchAction: "none" }} className="flex-1 relative overflow-hidden cursor-grab active:cursor-grabbing select-none"
            onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={() => (dragRef.current = null)}>
            {empty ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-500">
                <Users size={40} className="mb-3" />
                <p className="mb-4">This tree is empty.</p>
                {canEdit && (
                  <button onClick={() => setModal({ type: "firstPerson" })}
                    className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm"><Plus size={15} /> Add first person</button>
                )}
              </div>
            ) : (
              <div style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, transformOrigin: "0 0", width: layout.w, height: layout.h, position: "relative", transition: animating ? "transform 450ms ease-in-out" : undefined }}>
                <svg aria-hidden="true" width={layout.w} height={layout.h} className={`absolute top-0 left-0 pointer-events-none ${animating ? "opacity-0" : "opacity-100 transition-opacity duration-300"}`}>
                  {/* A link that takes a detour across the chart is drawn exactly
                      like any other: it is the same relationship, and only the
                      route differs. Styling it apart implied a different kind of
                      connection. The only line that looks different is a
                      non-biological one, where the difference is real. */}
                  {layout.links.map((l, i) => (
                    <polyline key={i} points={l.pts.map((p) => p.join(",")).join(" ")} fill="none"
                      stroke={l.relation && l.relation !== "biological" ? "#a78bfa" : "#9ca3af"}
                      strokeWidth="1.5" strokeDasharray={l.relation && l.relation !== "biological" ? "4 3" : ""} />
                  ))}
                  {layout.marriages.map((m, i) => (
                    <g key={"m" + i}>
                      <line x1={m.x1} y1={m.y} x2={m.x2} y2={m.y}
                        stroke={m.union && m.union.status === "divorced" ? "#f87171" : "#9ca3af"} strokeWidth="1.5"
                        strokeDasharray={m.union && m.union.status === "divorced" ? "4 3" : ""} />
                      <circle cx={(m.x1 + m.x2) / 2} cy={m.y} r="7" fill="white" stroke="#9ca3af" strokeWidth="1.2" />
                      <text x={(m.x1 + m.x2) / 2} y={m.y + 3.5} textAnchor="middle" fontSize="9" fill="#6b7280">
                        {m.union && m.union.status === "divorced" ? "÷" : "⚭"}
                      </text>
                    </g>
                  ))}
                </svg>
                {layout.nodes.map((n) => {
                  const p = tree.people[n.id]; if (!p) return null;
                  const hasKids = tree.unions.some((u) => u.partners.includes(n.id) && u.children.length > 0);
                  const isCollapsed = collapsed.has(n.id);
                  const desc = isCollapsed ? countDescendants(tree, n.id) : 0;
                  const openCard = () => {
                    if (relMode) { pickForRelationship(n.id); return; }
                    if (mode === "focus" && n.id !== centerId) setCenterId(n.id);
                    else setSelected(n.id);
                  };
                  return (
                    <div key={n.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${fullName(p)}${lifespan(p) ? ", " + lifespan(p) : ""} — ${relMode ? "select for relationship" : "open profile"}`}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCard(); } }}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={openCard}
                      style={{ position: "absolute", left: n.x, top: n.y, width: CW, height: CH, transition: "left 450ms ease-in-out, top 450ms ease-in-out" }}
                      className={`relative bg-white rounded-xl border-2 shadow-sm cursor-pointer hover:shadow-md px-2 py-2.5 flex flex-col items-center justify-center text-center overflow-visible ${
                        relMode && relPick.includes(n.id) ? "border-violet-500 ring-4 ring-violet-200"
                          : relMode && relResult?.commonAncestorId === n.id ? "border-amber-400 ring-4 ring-amber-200"
                          : relMode && relPath.has(n.id) ? "border-violet-300 ring-2 ring-violet-100"
                          : relMode ? "border-gray-200 opacity-60 hover:opacity-100 hover:border-violet-300"
                          : highlightId === n.id ? "border-amber-400 ring-4 ring-amber-200"
                          : mode === "focus" && n.id === centerId ? "border-blue-400 ring-2 ring-blue-200"
                          : "border-gray-200 hover:border-blue-300"
                      }`}>
                      {relMode && relPick.includes(n.id) && (
                        <span className="absolute -top-2.5 -left-2.5 w-6 h-6 rounded-full bg-violet-600 text-white text-xs font-bold flex items-center justify-center shadow">
                          {relPick.indexOf(n.id) + 1}
                        </span>
                      )}
                      {relMode && relResult?.commonAncestorId === n.id && (
                        <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[10px] font-semibold shadow">
                          common ancestor
                        </span>
                      )}
                      <Avatar p={p} size={52} text="text-lg" className={`ring-2 ring-offset-2 ${ringColor(p.gender)}`} />
                      <div className="mt-1.5 w-full text-sm font-semibold text-gray-800 leading-tight line-clamp-2 break-words">{fullName(p)}</div>
                      {lifespan(p) && <div className="text-xs text-gray-500 mt-0.5">{lifespan(p)}</div>}
                      {/* Sits on the card's bottom edge rather than floating in
                          dead space inside it — reads as a control, not a stray mark. */}
                      {hasKids && n.anchor && mode === "tree" && (
                        <button
                          aria-label={isCollapsed ? `Show ${desc} hidden relatives` : "Hide this branch"}
                          onClick={(e) => { e.stopPropagation(); toggleCollapse(n.id); }}
                          className={`absolute -bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-0.5 h-6 px-2 rounded-full border text-xs font-medium shadow-sm ${
                            isCollapsed
                              ? "bg-blue-600 border-blue-600 text-white hover:bg-blue-700"
                              : "bg-white border-gray-300 text-gray-500 hover:text-blue-600 hover:border-blue-300"
                          }`}>
                          {isCollapsed ? <><ChevronDown size={12} />{desc}</> : <ChevronUp size={12} />}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Relationship finder panel */}
      {relMode && !person && (
        <div className="fixed bottom-0 left-0 right-0 z-40 flex justify-center p-4 pointer-events-none">
          <div className="pointer-events-auto bg-white border border-violet-200 shadow-xl rounded-xl px-4 py-3 max-w-lg w-full">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {relPick.length < 2 ? (
                  <>
                    <div className="text-sm font-semibold text-gray-800">
                      {relPick.length === 0 ? "Pick two people" : "Now pick a second person"}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {relPick.length === 0
                        ? "Tap anyone on the tree to see how they're related."
                        : `Comparing with ${fullName(tree.people[relPick[0]] ?? {})}.`}
                    </div>
                  </>
                ) : relResult?.kind === "none" ? (
                  <>
                    <div className="text-sm font-semibold text-gray-800">No connection found</div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {fullName(tree.people[relPick[0]] ?? {})} and {fullName(tree.people[relPick[1]] ?? {})} aren't
                      linked anywhere in this tree yet.
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm text-gray-800">
                      <b>{fullName(tree.people[relPick[1]] ?? {})}</b> is{" "}
                      <b>{fullName(tree.people[relPick[0]] ?? {})}</b>'s{" "}
                      <span className="text-violet-700 font-semibold">{relResult.label}</span>
                      {relResult.note ? <span className="text-gray-500"> ({relResult.note})</span> : null}.
                    </div>
                    {relResult.detail && (
                      <div className="text-xs text-gray-500 mt-1">{relResult.detail}</div>
                    )}
                    {relResult.alsoBlood && (
                      <div className="text-xs text-gray-500 mt-1">Also their {relResult.alsoBlood}.</div>
                    )}
                    {relResult.commonAncestorId && tree.people[relResult.commonAncestorId] && (
                      <div className="text-xs text-gray-500 mt-1">
                        Common ancestor: <b className="text-gray-700">{fullName(tree.people[relResult.commonAncestorId])}</b>
                        {" — "}{relResult.generations.a} generation{relResult.generations.a === 1 ? "" : "s"} up from the first,
                        {" "}{relResult.generations.b} from the second.
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                {relPick.length > 0 && (
                  <button onClick={() => setRelPick([])}
                    className="text-xs px-2 py-1 border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-600">
                    Clear
                  </button>
                )}
                <button aria-label="Exit relationship mode" onClick={exitRelMode} className="p-1.5 text-gray-400 hover:text-gray-700 rounded hover:bg-gray-100">
                  <X size={15} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile actions sheet */}
      {showMenu && (
        <div className="fixed inset-0 z-50 sm:hidden" onClick={() => setShowMenu(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div role="dialog" aria-modal="true" aria-label="Tree menu" className="absolute bottom-0 left-0 right-0 bg-white rounded-t-2xl px-2 pt-1 pb-8 shadow-2xl max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}>
            <div className="w-10 h-1 rounded-full bg-gray-300 mx-auto my-2" />
            <div className="flex items-center justify-between px-3 pb-1">
              <span className="text-base font-bold text-gray-800 truncate">{tree.name}</span>
              <button aria-label="Close menu" onClick={() => setShowMenu(false)} className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400"><X size={17} /></button>
            </div>

            {!person && (
              <>
                <SheetHeading>View</SheetHeading>
                <SheetRow icon={Focus} label="Focus view" active={mode === "focus"}
                  desc="One person and their immediate family — easiest on a phone"
                  onClick={() => { if (mode !== "focus") enterFocus(); setShowMenu(false); }} />
                <SheetRow icon={Network} label="Whole tree" active={mode === "tree"}
                  desc="Every generation on one canvas — pinch and drag to explore"
                  onClick={() => { setMode("tree"); setShowMenu(false); }} />
                <SheetRow icon={Maximize2} label="Re-center the view"
                  desc="Lost while panning? Bring the tree back on screen"
                  onClick={() => { fitView(); setShowMenu(false); }} />

                <SheetHeading>Explore</SheetHeading>
                {canEdit && (
                  <SheetRow icon={Sparkles} label="Find relatives in public trees"
                    desc="Compare this tree with public ones and suggest people you're missing"
                    onClick={() => { setShowMenu(false); setShowSuggest(true); }} />
                )}
                <SheetRow icon={GitCompareArrows} label="How are two people related?"
                  desc="Pick any two relatives and see the connection — cousin, aunt, in-law"
                  onClick={() => { setMode("tree"); setCollapsed(new Set()); setRelMode(true); setShowMenu(false); }} />
              </>
            )}

            <SheetHeading>Manage</SheetHeading>
            {role === "owner" && (
              <SheetRow icon={SettingsIcon} label="Tree settings"
                desc="Invite family, rename, make public or private, delete"
                onClick={() => { setShowMenu(false); navigate(`/tree/${id}/settings`); }} />
            )}
            {isMember && (
              <SheetRow icon={History} label="Change history"
                desc="See who changed what, and restore any earlier version"
                onClick={() => { setShowHistory(true); setShowMenu(false); }} />
            )}
            {isMember && (
              <SheetRow icon={MessagesSquare} label="Family threads"
                desc="Start a topic — an event, a memory, a question for everyone"
                onClick={() => { setShowMenu(false); navigate(`/tree/${id}/threads`); }} />
            )}

          </div>
        </div>
      )}

      {/* Undo toast */}
      {undoState && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-gray-900 text-white rounded-full pl-4 pr-2 py-2 shadow-lg">
          <span className="text-sm">Removed {undoState.name}</span>
          <button onClick={undoRemove} className="text-sm font-semibold text-amber-300 hover:text-amber-200 px-2">Undo</button>
          <button aria-label="Dismiss" onClick={() => setUndoState(null)} className="p-1 text-gray-400 hover:text-white"><X size={14} /></button>
        </div>
      )}

      {/* Modals */}
      {showSuggest && (
        <SuggestionsModal tree={tree} onClose={() => setShowSuggest(false)} onApply={applySuggestion} />
      )}
      {showHistory && (
        <HistoryModal
          treeId={tree.id}
          tree={tree}
          canEdit={canEdit}
          onClose={() => setShowHistory(false)}
          onRestored={(res) => {
            const people = res.data?.people ?? {}, unions = res.data?.unions ?? [];
            versionRef.current = res.version;
            baseRef.current = { name: res.name, people, unions };
            suppressSaveRef.current = true;
            setSelected(null);
            setTree((t) => (t ? { ...t, name: res.name, people, unions } : t));
            setSaveState("saved");
          }}
        />
      )}
      {modal?.type === "firstPerson" && (
        <Modal title="Add first person" onClose={() => setModal(null)}>
          <PersonModalForm initial={blankPersonForm()} submitLabel="Add" onSubmit={addFirstPerson} />
        </Modal>
      )}
      {modal?.type === "addSpouse" && (
        <Modal title={`Add spouse / partner for ${fullName(tree.people[modal.pid])}`} onClose={() => setModal(null)}>
          <PersonModalForm initial={{ ...blankPersonForm(), gender: tree.people[modal.pid].gender === "male" ? "female" : "male" }}
            showUnionFields submitLabel="Add spouse"
            onSubmit={(f) => { addSpouse(modal.pid, f); setModal(null); }} />
        </Modal>
      )}
      {modal?.type === "addChild" && person && (
        <Modal title={`Add child of ${fullName(person)}`} onClose={() => setModal(null)}>
          <AddChildForm data={tree} pid={selected} onSubmit={(f) => { addChild(f); setModal(null); }} />
        </Modal>
      )}
      {modal?.type === "addParents" && person && (
        <Modal title={`Add parents of ${fullName(person)}`} onClose={() => setModal(null)}>
          <AddParentsForm onSubmit={(f) => { addParents(f); setModal(null); }} />
        </Modal>
      )}
      {modal?.type === "confirmDelete" && (
        <Modal title="Remove person" onClose={() => setModal(null)}>
          <p className="text-sm text-gray-600 mb-1">Remove <b>{fullName(tree.people[modal.pid])}</b> from this tree?</p>
          <p className="text-xs text-gray-500 mb-4">They will be detached from all marriages and parent–child links. Other people are kept.</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setModal(null)} className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
            <button onClick={() => removePerson(modal.pid)} className="px-3 py-1.5 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700">Remove</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
