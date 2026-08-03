import { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Pencil, Camera, Heart, Baby, ArrowUp, Trash2, ImagePlus, X, Instagram, Facebook, UserCheck, ArrowRight } from "lucide-react";
import * as api from "../lib/api";
import { uid, fullName, formalName, lifespan, yr, relBadge, statusLabel, downscalePhoto, MAX_SCRAPBOOK_PHOTOS, MAX_RECORDS, SOCIAL_PLATFORMS, socialUrl } from "../lib/model";
import RecordsSection from "./RecordsSection";
import TimelineSection from "./TimelineSection";
import AlbumComments from "./AlbumComments";

const SOCIAL_ICONS = { instagram: Instagram, facebook: Facebook };
import { Avatar, Field, TInput, TSelect, PersonChipButton } from "./ui";

// Defined at module scope — defining these inside PersonPage would recreate
// them on every keystroke, remounting the form and dropping input focus.
const Info = ({ label, value }) => value ? (
  <div>
    <div className="text-xs text-gray-500 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-gray-700 mt-0.5">{value}</div>
  </div>
) : null;

const Section = ({ title, right, children }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
    <div className="flex items-center justify-between mb-3">
      <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
      {right}
    </div>
    {children}
  </div>
);

export default function PersonPage({ person, tree, canEdit, onBack, onSelect, updatePerson, updateUnion, openModal, onPhotoUpload, onGalleryUpload, onRecordUpload, isMember = true, isOwner = false, user = null, claims = [], onClaimChange }) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(person);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const photoRef = useRef();
  // scrapbook — albums of photos grouped under a title
  const galleryInputRef = useRef();
  const addToAlbumRef = useRef();
  const [memFiles, setMemFiles] = useState(null); // [{blob, url}] staged for a new album
  const [memTitle, setMemTitle] = useState("");
  const [memDate, setMemDate] = useState("");
  const [memBusy, setMemBusy] = useState(false);
  const [memErr, setMemErr] = useState("");
  const [viewer, setViewer] = useState(null); // {albumId, index}
  // migrate old single-photo memories ({url, caption}) into album shape,
  // merging old items that share the same caption into one album
  const albums = (() => {
    const out = [];
    const byTitle = {};
    for (const g of person.gallery ?? []) {
      if (g.photos) { out.push(g); continue; }
      const title = (g.caption || "").trim();
      if (title && byTitle[title]) {
        byTitle[title].photos.push({ id: g.id, url: g.url });
        if (!byTitle[title].date && g.date) byTitle[title].date = g.date;
      } else {
        const album = { id: g.id, title, date: g.date || "", photos: [{ id: g.id, url: g.url }] };
        out.push(album);
        if (title) byTitle[title] = album;
      }
    }
    return out;
  })();
  const viewerAlbum = viewer ? albums.find((a) => a.id === viewer.albumId) : null;
  const photoCount = albums.reduce((n, a) => n + a.photos.length, 0);
  const photosRemaining = MAX_SCRAPBOOK_PHOTOS - photoCount;

  const myUnions = tree.unions.filter((u) => u.partners.includes(person.id));
  const parentUnion = tree.unions.find((u) => u.children.some((c) => c.personId === person.id));
  const parents = parentUnion ? parentUnion.partners.map((id) => tree.people[id]).filter(Boolean) : [];
  const siblings = parentUnion
    ? parentUnion.children.filter((c) => c.personId !== person.id).map((c) => tree.people[c.personId]).filter(Boolean)
    : [];
  const childCount = myUnions.reduce((n, u) => n + u.children.length, 0);
  const spouseCount = myUnions.filter((u) => u.partners.length === 2).length;

  /* ---- who this node is ----
     The link that makes one profile the source of truth. Members can see the
     links (knowing which relatives have accounts is the point); only the tree
     owner sets them. The email lives in its own members-only table, never in
     the tree data that a public tree exposes. */
  const claim = claims.find((c) => c.person_id === person.id) ?? null;
  /* Details and scrapbook belong to the linked person; relationships,
     documents and notes stay with the tree. The server enforces this — these
     flags only stop the UI offering an edit that would be dropped. */
  const canEditPersonal = canEdit && !claim;
  const claimedByMe = claim && user && claim.email === (user.email || "").toLowerCase();
  const takenElsewhere = (email) =>
    claims.find((c) => c.person_id !== person.id && c.email === email.trim().toLowerCase());
  const [claimInput, setClaimInput] = useState("");
  const [claimErr, setClaimErr] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);

  const saveClaim = async (email) => {
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setClaimErr("That doesn't look like an email address."); return; }
    const clash = takenElsewhere(e);
    if (clash) {
      const other = tree.people[clash.person_id];
      setClaimErr(`${e} is already linked to ${other ? fullName(other) : "another person"} in this tree.`);
      return;
    }
    setClaimBusy(true); setClaimErr("");
    try { await api.setClaim(tree.id, person.id, e); setClaimInput(""); await onClaimChange?.(); }
    catch (err) {
      /* RLS refusals arrive as a raw Postgres message. Say what was refused
         and what to do about it, rather than showing the constraint. */
      setClaimErr(/row-level security|violates/i.test(err.message)
        ? (isOwner
            ? "The database refused that link. The tree's claim rules may not be installed yet — run add-claims.sql and add-self-claim.sql."
            : "You can only link a person to your own email address, and only on a tree you can edit.")
        : err.message);
    }
    setClaimBusy(false);
  };

  const clearClaim = async () => {
    setClaimBusy(true); setClaimErr("");
    try { await api.removeClaim(tree.id, person.id); await onClaimChange?.(); }
    catch (err) { setClaimErr(err.message); }
    setClaimBusy(false);
  };

  /* Save writes ONLY the fields this form edits. The form snapshots the whole
     person when Edit is clicked, so writing it all back would revert anything
     that changed while the form was open — upload a profile photo mid-edit
     and Save would quietly put the old one back. */
  const EDITABLE = ["firstName", "middleName", "lastName", "gender", "occupation",
    "birthDate", "birthPlace", "deathDate", "causeOfDeath", "burialPlace",
    "bio", "notes", "socials"];
  const save = () => {
    const patch = {};
    for (const k of EDITABLE) patch[k] = form[k];
    updatePerson(person.id, patch);
    setEditing(false);
  };

  const onPhoto = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    setPhotoBusy(true); setPhotoErr("");
    try {
      const blob = await downscalePhoto(f);
      await onPhotoUpload(person.id, blob);
    } catch (err) {
      setPhotoErr("Photo upload failed — try again.");
    }
    setPhotoBusy(false);
  };

  const readFiles = async (fileList) => {
    const out = [];
    for (const f of Array.from(fileList)) {
      const blob = await downscalePhoto(f, 1200);
      out.push({ blob, url: URL.createObjectURL(blob) });
    }
    return out;
  };

  const uploadStaged = async (staged) => {
    const photos = [];
    for (const f of staged) {
      const photoId = uid();
      const url = await onGalleryUpload(person.id, photoId, f.blob);
      photos.push({ id: photoId, url });
      URL.revokeObjectURL(f.url);
    }
    return photos;
  };

  const capFiles = (files) => {
    if (photosRemaining <= 0) {
      setMemErr(`${person.firstName || "This person"}'s scrapbook is full (${MAX_SCRAPBOOK_PHOTOS} photos max) — delete some photos to make room.`);
      return null;
    }
    if (files.length > photosRemaining) {
      setMemErr(`Only ${photosRemaining} more photo${photosRemaining !== 1 ? "s" : ""} fit (limit is ${MAX_SCRAPBOOK_PHOTOS} per person) — keeping the first ${photosRemaining}.`);
      return files.slice(0, photosRemaining);
    }
    return files;
  };

  const onMemoryFiles = async (e) => {
    let files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (!files.length) return;
    setMemErr("");
    files = capFiles(files);
    if (!files) return;
    try {
      setMemFiles(await readFiles(files));
      setMemTitle(""); setMemDate("");
    } catch {
      setMemErr("Couldn't read one of those images — use JPG or PNG. (iPhone HEIC photos may need to be shared as JPG.)");
    }
  };

  const saveAlbum = async () => {
    if (!memFiles?.length) return;
    setMemBusy(true); setMemErr("");
    try {
      const photos = await uploadStaged(memFiles);
      updatePerson(person.id, { gallery: [...albums, { id: uid(), title: memTitle.trim(), date: memDate, photos }] });
      setMemFiles(null);
    } catch {
      setMemErr("Upload failed — check your connection and try again.");
    }
    setMemBusy(false);
  };

  const updateAlbum = (albumId, fields) =>
    updatePerson(person.id, { gallery: albums.map((a) => (a.id === albumId ? { ...a, ...fields } : a)) });

  const deleteAlbum = (albumId) => {
    updatePerson(person.id, { gallery: albums.filter((a) => a.id !== albumId) });
    setViewer(null);
  };

  const onAddToAlbum = async (e) => {
    let files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (!files.length || !viewerAlbum) return;
    setMemErr("");
    files = capFiles(files);
    if (!files) { window.alert(`Scrapbook is full (${MAX_SCRAPBOOK_PHOTOS} photos max per person) — delete some photos to make room.`); return; }
    setMemBusy(true);
    try {
      const photos = await uploadStaged(await readFiles(files));
      updateAlbum(viewerAlbum.id, { photos: [...viewerAlbum.photos, ...photos] });
    } catch { /* transient upload failure — user can retry */ }
    setMemBusy(false);
  };

  const deleteCurrentPhoto = () => {
    if (!viewer || !viewerAlbum) return;
    const photos = viewerAlbum.photos.filter((_, i) => i !== viewer.index);
    if (!photos.length) { deleteAlbum(viewer.albumId); return; }
    updateAlbum(viewer.albumId, { photos });
    setViewer({ ...viewer, index: Math.min(viewer.index, photos.length - 1) });
  };

  return (
    <div className="flex-1 overflow-y-auto bg-gray-100">
      <div className="max-w-3xl mx-auto px-6 py-5">
        <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 mb-4">
          <ChevronLeft size={16} /> Back to tree
        </button>

        {/* Header card */}
        <div className="bg-white rounded-xl border border-gray-200 p-6 mb-4 flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <div className="relative flex-shrink-0">
            <Avatar p={person} size={96} text="text-2xl" />
            {canEdit && !claim && (
              <button aria-label={person.photo ? "Change photo" : "Add photo"} title={person.photo ? "Change photo" : "Add photo"} onClick={() => photoRef.current.click()} disabled={photoBusy}
                className="absolute -bottom-1 -right-1 bg-white border border-gray-300 rounded-full p-1.5 shadow-sm hover:bg-gray-50 text-gray-600 disabled:opacity-50">
                <Camera size={14} />
              </button>
            )}
            <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 flex-wrap">
                  {formalName(person)}
                  {isMember && claim && (
                    <span title={`Linked to ${claim.email}`}
                      className={`inline-flex items-center gap-1 text-[11px] font-medium rounded-full px-2 py-0.5 ${
                        claimedByMe ? "bg-blue-50 text-blue-700" : "bg-gray-100 text-gray-600"}`}>
                      <UserCheck size={11} /> {claimedByMe ? "This is you" : claim.email.split("@")[0]}
                    </span>
                  )}
                </h2>
                <div className="text-sm text-gray-500 mt-0.5">
                  {[lifespan(person), person.occupation, person.deathDate ? "Deceased" : ""].filter(Boolean).join(" · ")}
                </div>
              </div>
              {canEdit && !editing && !claim && (
                <button onClick={() => { setForm(person); setEditing(true); }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 flex-shrink-0">
                  <Pencil size={13} /> Edit
                </button>
              )}
            </div>
            <div className="flex gap-4 mt-3 text-xs text-gray-500">
              <span>{parents.length} parent{parents.length !== 1 ? "s" : ""}</span>
              <span>{spouseCount} spouse{spouseCount !== 1 ? "s" : ""}</span>
              <span>{childCount} child{childCount !== 1 ? "ren" : ""}</span>
              <span>{siblings.length} sibling{siblings.length !== 1 ? "s" : ""}</span>
            </div>
            {isMember && SOCIAL_PLATFORMS.some((s) => (person.socials?.[s.key] || "").trim()) && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {SOCIAL_PLATFORMS.map((s) => {
                  const val = (person.socials?.[s.key] || "").trim();
                  if (!val) return null;
                  const Icon = SOCIAL_ICONS[s.key];
                  return (
                    <a key={s.key} href={socialUrl(s.key, val)} target="_blank" rel="noopener noreferrer" title={s.label}
                      className="p-1.5 rounded-lg border border-gray-200 text-gray-500 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50 transition-colors">
                      <Icon size={15} />
                    </a>
                  );
                })}
              </div>
            )}
            {/* A linked person's details are read-only here, so say where they
                do live. A small tinted strip reads as an explanation; a bare
                paragraph read like an error where the Edit button used to be. */}
            {isMember && claim && (
              <div className={`mt-3 flex items-start gap-2.5 rounded-lg px-3 py-2.5 ${
                claimedByMe ? "bg-blue-50 border border-blue-100" : "bg-gray-50 border border-gray-200"}`}>
                <UserCheck size={15} className={`mt-0.5 flex-shrink-0 ${claimedByMe ? "text-blue-500" : "text-gray-400"}`} />
                <div className="text-xs leading-relaxed min-w-0">
                  {claimedByMe ? (
                    <>
                      <span className="font-medium text-gray-800">Kept in your profile</span>
                      <span className="text-gray-600"> — edit once and every tree you're linked in updates.</span>
                      <button onClick={() => navigate("/profile")}
                        className="mt-1.5 flex items-center gap-1 text-blue-600 font-medium hover:underline">
                        Edit my profile <ArrowRight size={12} />
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="font-medium text-gray-800">Kept by {claim.email.split("@")[0]}</span>
                      <span className="text-gray-600"> in their own profile, so these details aren't edited here.
                        This tree still keeps the relationships, notes and documents.</span>
                    </>
                  )}
                </div>
              </div>
            )}
            {photoBusy && <div className="text-xs text-gray-500 mt-2">Uploading photo…</div>}
            {photoErr && <div className="text-xs text-red-500 mt-2">{photoErr}</div>}
            {canEdit && !claim && person.photo && !photoBusy && (
              <button onClick={() => updatePerson(person.id, { photo: "" })} className="text-xs text-gray-500 hover:text-red-500 mt-2 py-1.5">Remove photo</button>
            )}
          </div>
        </div>

        {editing ? (
          <Section title="Edit details">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
              <Field label="First name"><TInput value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></Field>
              <Field label="Middle name"><TInput value={form.middleName ?? ""} onChange={(e) => setForm({ ...form, middleName: e.target.value })} /></Field>
              <Field label="Last name"><TInput value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
              <Field label="Gender">
                <TSelect value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                  <option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
                </TSelect>
              </Field>
              <Field label="Occupation"><TInput value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} /></Field>
              <Field label="Birth date"><TInput type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></Field>
              <Field label="Birthplace"><TInput value={form.birthPlace} onChange={(e) => setForm({ ...form, birthPlace: e.target.value })} /></Field>
              <Field label="Death date"><TInput type="date" value={form.deathDate} onChange={(e) => setForm({ ...form, deathDate: e.target.value })} /></Field>
              {form.deathDate ? <Field label="Cause of death"><TInput value={form.causeOfDeath ?? ""} onChange={(e) => setForm({ ...form, causeOfDeath: e.target.value })} /></Field> : <div />}
              {form.deathDate ? <Field label="Burial place"><TInput value={form.burialPlace ?? ""} onChange={(e) => setForm({ ...form, burialPlace: e.target.value })} placeholder="Cemetery, city…" /></Field> : null}
            </div>
            <Field label="About (blurb / life story)">
              <textarea value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} rows={5}
                placeholder="Write a short biography — who they were, what they loved, stories worth remembering…"
                className="w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </Field>
            <Field label="Notes (private research notes)">
              <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2}
                className="w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </Field>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mt-1 mb-2">Social links — handle or full URL</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
              {SOCIAL_PLATFORMS.map((s) => (
                <Field key={s.key} label={s.label}>
                  <TInput value={form.socials?.[s.key] ?? ""}
                    placeholder={s.key === "website" ? "example.com" : "@handle or URL"}
                    onChange={(e) => setForm({ ...form, socials: { ...(form.socials || {}), [s.key]: e.target.value } })} />
                </Field>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(false)} className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
              <button onClick={save} className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">Save</button>
            </div>
          </Section>
        ) : (
          <>
            <Section title="About">
              {person.bio ? (
                <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{person.bio}</p>
              ) : (
                <p className="text-sm text-gray-500">
                  No biography yet{canEdit ? ` — click Edit to write a blurb about ${person.firstName || "this person"}.` : "."}
                </p>
              )}
            </Section>
            <Section title="Details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Info label="Born" value={[person.birthDate, person.birthPlace].filter(Boolean).join(" · ")} />
                <Info label="Died" value={[person.deathDate, person.causeOfDeath].filter(Boolean).join(" · ")} />
                <Info label="Buried" value={person.burialPlace} />
                <Info label="Occupation" value={person.occupation} />
                <Info label="Notes" value={person.notes} />
              </div>
              {!person.birthDate && !person.deathDate && !person.occupation && !person.notes && (
                <p className="text-sm text-gray-500">No details yet.</p>
              )}
            </Section>
          </>
        )}

        {/* Timeline — members only; a life story is more than public trees need.
            Hand-added moments belong to the linked person's profile, so the
            controls go with them; the tree still contributes the births,
            marriages and children it works out from its own relationships. */}
        {isMember && <Section title="Timeline">
          {claim && (
            <p className="text-xs text-gray-500 -mt-1 mb-3">
              {claimedByMe
                ? "Your own moments are kept in your profile — the dates below come from this tree's relationships."
                : `Moments are added by ${claim.email.split("@")[0]} in their profile. This tree still supplies the births, marriages and children.`}
            </p>
          )}
          <TimelineSection
            person={person}
            tree={tree}
            canEdit={canEditPersonal}
            updatePerson={updatePerson}
            onSelect={onSelect}
            onOpenAlbum={(albumId) => setViewer({ albumId, index: 0 })}
          />
        </Section>}

        {/* Scrapbook — members only; family photos aren't for public browsing. */}
        {isMember && <Section
          title="Scrapbook"
          right={canEditPersonal && albums.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500">{photoCount}/{MAX_SCRAPBOOK_PHOTOS}</span>
              {photosRemaining > 0 && (
                <button onClick={() => galleryInputRef.current.click()}
                  className="flex items-center gap-1 text-xs text-blue-600 hover:underline">
                  <ImagePlus size={13} /> New album
                </button>
              )}
            </div>
          )}
        >
          <input ref={galleryInputRef} type="file" accept="image/*" multiple className="hidden" onChange={onMemoryFiles} />
          {memErr && <p className="text-xs text-red-500 mb-2">{memErr}</p>}
          {albums.length === 0 ? (
            <button
              onClick={() => canEditPersonal && galleryInputRef.current.click()}
              disabled={!canEditPersonal}
              className="w-full border-2 border-dashed border-gray-200 rounded-xl py-10 px-6 text-center transition-colors enabled:hover:border-blue-300 enabled:hover:bg-blue-50 enabled:cursor-pointer">
              <ImagePlus size={28} className="mx-auto text-gray-300 mb-2" />
              <p className="text-sm text-gray-500">
                {canEditPersonal
                  ? `Start ${person.firstName ? `${person.firstName}'s` : "the"} scrapbook — pick a few photos to create the first album.`
                  : "No memories here yet."}
              </p>
            </button>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {albums.map((a) => (
                <button key={a.id} onClick={() => setViewer({ albumId: a.id, index: 0 })} className="group text-left">
                  <div className="relative aspect-square rounded-xl overflow-hidden border border-gray-200 shadow-sm group-hover:shadow-md transition-shadow bg-gray-100">
                    <img src={a.photos[0]?.url} alt={a.title || "Album"}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    {a.photos.length > 1 && (
                      <span className="absolute top-2 right-2 bg-black/60 text-white text-xs rounded-full px-2 py-0.5">{a.photos.length}</span>
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2.5 pb-2 pt-8">
                      <div className="text-white text-sm font-medium leading-tight line-clamp-2">{a.title || "Untitled"}</div>
                      {a.date && <div className="text-white/70 text-xs mt-0.5">{yr(a.date)}</div>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Section>}

        {/* Documents & records — invited members only; public visitors can't
            mint signed URLs for the private bucket anyway. */}
        {isMember && <Section
          title="Documents & records"
          right={(person.records ?? []).length > 0 && (
            <span className="text-xs text-gray-500">{(person.records ?? []).length}/{MAX_RECORDS}</span>
          )}
        >
          {claim && (
            <p className="text-xs text-gray-500 -mt-1 mb-3">
              {claimedByMe
                ? "Kept in your profile, so the same documents appear in every tree you're linked in."
                : `Kept by ${claim.email.split("@")[0]} in their profile, so they appear in every tree they're linked in.`}
            </p>
          )}
          <RecordsSection
            person={person}
            canEdit={canEditPersonal}
            onRecordUpload={onRecordUpload}
            updatePerson={updatePerson}
          />
        </Section>}

        {/* Family */}
        <Section title="Family">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            {parents.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Parents</h4>
                {parents.map((p) => <PersonChipButton key={p.id} p={p} onClick={() => onSelect(p.id)} />)}
              </div>
            )}
            {siblings.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Siblings</h4>
                {siblings.map((p) => <PersonChipButton key={p.id} p={p} onClick={() => onSelect(p.id)} />)}
              </div>
            )}
          </div>
          {myUnions.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Spouses & partners</h4>
              {myUnions.map((u) => {
                const otherId = u.partners.find((q) => q !== person.id);
                const other = otherId ? tree.people[otherId] : null;
                return (
                  <div key={u.id} className="mb-2 border border-gray-100 rounded-lg p-2 flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-48">
                      {other ? <PersonChipButton p={other} onClick={() => onSelect(other.id)} sub={statusLabel[u.status] + (u.marriageDate ? ` · m. ${yr(u.marriageDate)}` : "")} />
                        : <div className="text-sm text-gray-500 px-2 py-1">Unknown partner</div>}
                    </div>
                    {canEdit && (
                      <div className="flex gap-2 w-full sm:w-64 sm:flex-shrink-0">
                        <TSelect value={u.status} onChange={(e) => updateUnion(u.id, { status: e.target.value })}>
                          <option value="married">Married</option><option value="partner">Partners</option>
                          <option value="divorced">Divorced</option><option value="widowed">Widowed</option>
                        </TSelect>
                        <TInput type="date" value={u.marriageDate} aria-label="Marriage date" title="Marriage date" onChange={(e) => updateUnion(u.id, { marriageDate: e.target.value })} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {childCount > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Children</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                {myUnions.map((u) =>
                  u.children.map((c) => {
                    const kid = tree.people[c.personId]; if (!kid) return null;
                    const otherId = u.partners.find((q) => q !== person.id);
                    const withName = otherId ? `with ${fullName(tree.people[otherId])}` : "";
                    return <PersonChipButton key={c.personId} p={kid} onClick={() => onSelect(kid.id)} sub={[relBadge[c.relation], withName].filter(Boolean).join(" · ")} />;
                  })
                )}
              </div>
            </div>
          )}
        </Section>

        {/* Linked account — owner assigns, members can see */}
        {/* The owner may link any node to anyone. An editor may only say "this
            is me" and unlink themselves again — self-assertion, not a claim
            about a third party. Viewers see nothing: a claim rewrites a node's
            details from the claimer's profile, which is an edit whoever it is
            about. RLS enforces all of it. */}
        {canEdit && (isOwner || !claim || claimedByMe) && (
          <Section title="Linked account">
            <p className="text-xs text-gray-500 -mt-1 mb-3 leading-relaxed">
              {isOwner
                ? "Record which real person this is. Their own profile then supplies the details, photo and scrapbook here. Only people you've shared this tree with can see the link — never visitors to a public tree."
                : "If this is you, link it: your own profile then supplies your details, photo and scrapbook in this tree, so you keep them current in one place. The tree's owner can unlink it."}
            </p>
            {claim ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-sm bg-gray-100 text-gray-700 rounded-lg px-2.5 py-1.5">
                  <UserCheck size={14} /> {claim.email}{claimedByMe ? " (you)" : ""}
                </span>
                {(isOwner || claimedByMe) && (
                  <button disabled={claimBusy}
                    onClick={() => window.confirm(
                      `Unlink ${claim.email}? This person goes back to the details, photo and scrapbook stored in this tree — nothing in ${claimedByMe ? "your" : "their"} profile is deleted.`
                    ) && clearClaim()}
                    className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-600 disabled:opacity-50">
                    Unlink
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {isOwner && (
                  <>
                    <div className="flex-1 min-w-48">
                      <TInput type="email" value={claimInput} placeholder="their@email.com"
                        aria-label="Email to link"
                        onChange={(e) => { setClaimInput(e.target.value); setClaimErr(""); }} />
                    </div>
                    <button disabled={claimBusy || !claimInput.trim()} onClick={() => saveClaim(claimInput)}
                      className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                      Link
                    </button>
                  </>
                )}
                {user?.email && !claims.some((c) => c.email === user.email.toLowerCase()) && (
                  <button disabled={claimBusy} onClick={() => saveClaim(user.email)}
                    className={isOwner
                      ? "px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50"
                      : "px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"}>
                    This is me
                  </button>
                )}
              </div>
            )}
            {claimErr && <p className="text-xs text-red-600 mt-2">{claimErr}</p>}
          </Section>
        )}

        {/* Actions */}
        {canEdit && (
          <div className="flex flex-wrap gap-2 pb-8">
            <button onClick={() => openModal({ type: "addSpouse", pid: person.id })}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-300 bg-white rounded-lg hover:bg-gray-50 text-gray-700"><Heart size={14} /> Add spouse</button>
            <button onClick={() => openModal({ type: "addChild" })}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-300 bg-white rounded-lg hover:bg-gray-50 text-gray-700"><Baby size={14} /> Add child</button>
            <button onClick={() => openModal({ type: "addParents" })} disabled={parents.length > 0}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-300 bg-white rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-40"><ArrowUp size={14} /> Add parents</button>
            <div className="flex-1" />
            <button onClick={() => openModal({ type: "confirmDelete", pid: person.id })}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-red-200 bg-white text-red-600 rounded-lg hover:bg-red-50"><Trash2 size={14} /> Remove from tree</button>
          </div>
        )}
      </div>

      {/* New-album dialog */}
      {memFiles && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onMouseDown={() => !memBusy && setMemFiles(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-[28rem] max-w-full max-h-full overflow-y-auto p-5" onMouseDown={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-gray-800 mb-3">New album — {memFiles.length} photo{memFiles.length !== 1 ? "s" : ""}</h3>
            <div className="grid grid-cols-4 gap-1.5 mb-3">
              {memFiles.slice(0, 8).map((f, i) => (
                <img key={i} src={f.url} alt="" className="w-full aspect-square object-cover rounded-md border border-gray-200" />
              ))}
              {memFiles.length > 8 && (
                <div className="w-full aspect-square rounded-md bg-gray-100 flex items-center justify-center text-sm text-gray-500">+{memFiles.length - 8}</div>
              )}
            </div>
            <Field label="Album title">
              <TInput value={memTitle} onChange={(e) => setMemTitle(e.target.value)} placeholder="Family reunion 2024…" autoFocus />
            </Field>
            <Field label="Date (optional)">
              <TInput type="date" value={memDate} onChange={(e) => setMemDate(e.target.value)} />
            </Field>
            {memErr && <p className="text-xs text-red-500 mb-2">{memErr}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setMemFiles(null)} disabled={memBusy} className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
              <button onClick={saveAlbum} disabled={memBusy} className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                {memBusy ? "Uploading…" : "Create album"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Album viewer */}
      {viewerAlbum && (() => {
        const idx = Math.min(viewer.index, viewerAlbum.photos.length - 1);
        const photo = viewerAlbum.photos[idx];
        const many = viewerAlbum.photos.length > 1;
        const go = (d) => setViewer({ ...viewer, index: (idx + d + viewerAlbum.photos.length) % viewerAlbum.photos.length });
        return (
          <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-3 sm:p-6" onMouseDown={() => setViewer(null)}>
            <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-full overflow-y-auto p-4" onMouseDown={(e) => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3 mb-3 px-1">
                <div className="min-w-0 flex-1">
                  {canEditPersonal ? (
                    <input key={viewerAlbum.id} defaultValue={viewerAlbum.title} placeholder="Album title…"
                      onBlur={(e) => e.target.value !== viewerAlbum.title && updateAlbum(viewerAlbum.id, { title: e.target.value })}
                      className="w-full font-semibold text-gray-800 bg-transparent border border-transparent hover:border-gray-300 focus:border-blue-400 rounded px-1 py-0.5 focus:outline-none" />
                  ) : (
                    <div className="font-semibold text-gray-800 px-1">{viewerAlbum.title || "Untitled"}</div>
                  )}
                  <div className="text-xs text-gray-500 px-1 mt-0.5">
                    {[viewerAlbum.date, `${idx + 1} of ${viewerAlbum.photos.length}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <button aria-label="Close album" onClick={() => setViewer(null)} className="p-2.5 text-gray-500 hover:text-gray-700 rounded-lg hover:bg-gray-100 flex-shrink-0"><X size={18} /></button>
              </div>

              <div className="relative bg-gray-950 rounded-xl overflow-hidden">
                <img src={photo.url} alt={viewerAlbum.title || "Photo"} className="w-full max-h-[60vh] object-contain" />
                {many && (
                  <>
                    <button onClick={() => go(-1)} className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/50 hover:bg-black/70 text-white rounded-full p-2"><ChevronLeft size={18} /></button>
                    <button onClick={() => go(1)} className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/50 hover:bg-black/70 text-white rounded-full p-2"><ChevronRight size={18} /></button>
                  </>
                )}
              </div>

              {many && (
                <div className="flex gap-1.5 overflow-x-auto mt-2 pb-1">
                  {viewerAlbum.photos.map((p, i) => (
                    <button key={p.id} onClick={() => setViewer({ ...viewer, index: i })} className="flex-shrink-0">
                      <img src={p.url} alt="" className={`w-14 h-14 object-cover rounded-md border-2 ${i === idx ? "border-blue-500" : "border-transparent opacity-70 hover:opacity-100"}`} />
                    </button>
                  ))}
                </div>
              )}

              {canEditPersonal && (
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <input ref={addToAlbumRef} type="file" accept="image/*" multiple className="hidden" onChange={onAddToAlbum} />
                  <button onClick={() => addToAlbumRef.current.click()} disabled={memBusy}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
                    <ImagePlus size={13} /> {memBusy ? "Uploading…" : "Add photos"}
                  </button>
                  <div className="flex-1" />
                  <button onClick={deleteCurrentPhoto} className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50">
                    <Trash2 size={13} /> Delete photo
                  </button>
                  <button onClick={() => window.confirm(`Delete the whole "${viewerAlbum.title || "Untitled"}" album?`) && deleteAlbum(viewerAlbum.id)}
                    className="px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg">
                    Delete album
                  </button>
                </div>
              )}

              {/* Comments belong to this tree, so a profile-owned album shown in
                  several trees keeps each family's remarks among that family.
                  Members only — the same people who can see the scrapbook. */}
              {isMember && (
                <AlbumComments
                  treeId={tree.id}
                  personId={person.id}
                  albumId={viewerAlbum.id}
                  user={user}
                  isOwner={isOwner}
                />
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
