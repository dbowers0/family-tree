import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Camera } from "lucide-react";
import * as api from "../lib/api";
import { downscalePhoto, SOCIAL_PLATFORMS } from "../lib/model";
import { Avatar, Field, TInput, TSelect } from "./ui";
import ProfileScrapbook from "./ProfileScrapbook";
import RecordsSection from "./RecordsSection";
import TimelineSection from "./TimelineSection";

/* ================= My profile =================
   Your own details, kept once. Every tree that has linked a person to this
   email shows these instead of its own copy.

   A page of its own rather than a section of Settings: this is content about
   you — the thing the whole app is for — not a preference like a password or
   an export button. Burying it under a gear icon says it's housekeeping.
============================================== */

const BLANK = {
  first_name: "", middle_name: "", last_name: "", gender: "", birth_date: "",
  birth_place: "", occupation: "", bio: "", photo: "", socials: {}, gallery: [], records: [], events: [],
};

const Card = ({ title, children }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
    <h3 className="text-sm font-semibold text-gray-700 mb-3">{title}</h3>
    {children}
  </div>
);

export default function MyProfile({ user }) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoRef = useRef();

  useEffect(() => {
    api.getMyProfile(user)
      .then((row) => setProfile(row ? { ...BLANK, ...row } : { ...BLANK }))
      .catch(() => setProfile({ ...BLANK }));
  }, [user]);

  const f = (key) => (e) => setProfile((p) => ({ ...p, [key]: e.target.value }));

  /* Save a single field immediately, for the parts that manage their own
     storage (scrapbook, documents) and shouldn't wait for the button. */
  const persist = async (patch) => {
    try { await api.saveMyProfile(user, patch); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  };

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const { user_id, email, ...fields } = profile;
      await api.saveMyProfile(user, fields);
      setMsg({ ok: true, text: "Saved — every tree linked to you now shows this." });
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  };

  /* Uploaded immediately rather than staged: the photo is a file in storage,
     and holding a blob across a form that might never be submitted is worse
     than an orphaned upload. Save still records the URL. */
  const onPhoto = async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    setPhotoBusy(true); setMsg(null);
    try {
      const url = await api.uploadProfilePhoto(user, await downscalePhoto(file));
      setProfile((p) => ({ ...p, photo: url }));
    } catch (err) { setMsg({ ok: false, text: err.message }); }
    setPhotoBusy(false);
  };

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="max-w-2xl mx-auto px-6 py-6">
        <button onClick={() => navigate("/")} className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 mb-4">
          <ChevronLeft size={16} /> Back to my trees
        </button>
        <h1 className="text-2xl font-bold text-gray-800">My profile</h1>
        <p className="text-sm text-gray-500 mt-1.5 mb-5 leading-relaxed">
          Your details, kept in one place. Any family tree that has linked a person to{" "}
          <b>{user.email}</b> shows these instead of its own copy — so you update them here once
          rather than asking every relative to fix their version. Each tree still keeps its own
          relationships, research notes and timeline.
        </p>

        {profile === null ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : (
          <>
            <Card title="Photo">
              <div className="flex items-center gap-4">
                <Avatar p={{ firstName: profile.first_name, lastName: profile.last_name, photo: profile.photo }}
                  size={80} text="text-2xl" />
                <div>
                  <button disabled={photoBusy} onClick={() => photoRef.current.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
                    <Camera size={14} /> {photoBusy ? "Uploading…" : profile.photo ? "Change photo" : "Add photo"}
                  </button>
                  {profile.photo && !photoBusy && (
                    <button onClick={() => setProfile((p) => ({ ...p, photo: "" }))}
                      className="block text-xs text-gray-500 hover:text-red-500 mt-1.5">Remove photo</button>
                  )}
                  <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
                </div>
              </div>
            </Card>

            <Card title="Details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
                <Field label="First name"><TInput value={profile.first_name} onChange={f("first_name")} /></Field>
                <Field label="Middle name"><TInput value={profile.middle_name} onChange={f("middle_name")} /></Field>
                <Field label="Last name"><TInput value={profile.last_name} onChange={f("last_name")} /></Field>
                <Field label="Gender">
                  <TSelect value={profile.gender} onChange={f("gender")}>
                    <option value="">—</option>
                    <option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
                  </TSelect>
                </Field>
                <Field label="Birth date"><TInput type="date" value={profile.birth_date} onChange={f("birth_date")} /></Field>
                <Field label="Birthplace"><TInput value={profile.birth_place} onChange={f("birth_place")} /></Field>
                <Field label="Occupation"><TInput value={profile.occupation} onChange={f("occupation")} /></Field>
              </div>
              <Field label="About you">
                <textarea rows={4} value={profile.bio} onChange={f("bio")}
                  placeholder="A short blurb — who you are, what you're into…"
                  className="w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
              </Field>
            </Card>

            <Card title="Social links">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
                {SOCIAL_PLATFORMS.map((s) => (
                  <Field key={s.key} label={s.label}>
                    <TInput value={profile.socials?.[s.key] ?? ""} placeholder="@handle or link"
                      onChange={(e) => setProfile((p) => ({ ...p, socials: { ...(p.socials || {}), [s.key]: e.target.value } }))} />
                  </Field>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Only people a tree has been shared with see these — never visitors to a public tree.
              </p>
            </Card>

            {/* Media saves as it changes rather than waiting for the button:
                the files are in storage the moment they're picked, so a list
                that only persisted on Save could disagree with what's stored. */}
            <Card title="Scrapbook">
              <ProfileScrapbook user={user} albums={profile.gallery ?? []}
                onChange={(gallery) => { setProfile((p) => ({ ...p, gallery })); persist({ gallery }); }} />
            </Card>

            {/* The tree derives births, marriages and children from its own
                relationships; only hand-added milestones come from here — so
                the stub tree below is correct, not a shortcut. */}
            <Card title="Timeline">
              <TimelineSection
                person={{ id: user.id, birthDate: profile.birth_date, birthPlace: profile.birth_place,
                          events: profile.events ?? [], gallery: profile.gallery ?? [], records: profile.records ?? [] }}
                tree={{ people: {}, unions: [] }}
                canEdit
                updatePerson={(_pid, patch) => { setProfile((p) => ({ ...p, ...patch })); persist(patch); }}
                onSelect={() => {}}
                onOpenAlbum={() => {}}
              />
            </Card>

            <Card title="Documents & records">
              <RecordsSection
                person={{ id: user.id, records: profile.records ?? [] }}
                canEdit
                onRecordUpload={(_pid, recordId, file) => api.uploadProfileRecord(user, recordId, file)}
                updatePerson={(_pid, patch) => {
                  setProfile((p) => ({ ...p, ...patch }));
                  persist(patch);
                }}
              />
              <p className="text-xs text-gray-500 mt-3">
                Kept once under your account instead of re-uploaded to every tree. Visible only to
                people a tree has been shared with — never to visitors of a public tree.
              </p>
            </Card>

            {msg && (
              <p className={`text-sm mb-3 ${msg.ok
                ? "text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5"
                : "text-red-600"}`}>{msg.text}</p>
            )}
            <button disabled={busy} onClick={save}
              className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 mb-8">
              {busy ? "Saving…" : "Save profile"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
