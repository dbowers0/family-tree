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

  /* ---- one save path ----
     There used to be two: a Save button for the text fields and a silent write
     for the parts that manage their own storage. Adding an album therefore
     wrote {gallery} on its own, and because that was the row's first write,
     every column you had typed but not yet saved was created at its default —
     your details and photo vanished.

     Now the whole profile saves itself, always as a complete row. Media
     changes are already in storage the moment they're picked, so waiting for a
     button was never right for them; and a form that saves some parts and not
     others is a trap however the writes are ordered. */
  const savedRef = useRef(null);   // JSON of the last state written

  useEffect(() => {
    if (profile === null) return;
    const body = JSON.stringify(profile);
    if (savedRef.current === null) { savedRef.current = body; return; }  // just loaded
    if (savedRef.current === body) return;

    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const { user_id, email, ...fields } = profile;
        await api.saveMyProfile(user, fields);
        savedRef.current = body;
        setMsg({ ok: true, text: "Saved — every tree linked to you shows this." });
        setTimeout(() => setMsg((m) => (m?.ok ? null : m)), 2500);
      } catch (e) { setMsg({ ok: false, text: e.message }); }
      setBusy(false);
    }, 700);
    return () => clearTimeout(t);
  }, [profile, user]);

  /* Uploaded immediately rather than staged: the photo is a file in storage,
     and holding a blob across a form that might never be submitted is worse
     than an orphaned upload. Dropping the URL into state is enough — the
     autosave above picks it up with everything else. */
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

            <Card title="Scrapbook">
              <ProfileScrapbook user={user} albums={profile.gallery ?? []}
                onChange={(gallery) => setProfile((p) => ({ ...p, gallery }))} />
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
                updatePerson={(_pid, patch) => setProfile((p) => ({ ...p, ...patch }))}
                onSelect={() => {}}
                onOpenAlbum={() => {}}
              />
            </Card>

            <Card title="Documents & records">
              <RecordsSection
                person={{ id: user.id, records: profile.records ?? [] }}
                canEdit
                onRecordUpload={(_pid, recordId, file) => api.uploadProfileRecord(user, recordId, file)}
                updatePerson={(_pid, patch) => setProfile((p) => ({ ...p, ...patch }))}
              />
              <p className="text-xs text-gray-500 mt-3">
                Kept once under your account instead of re-uploaded to every tree. Visible only to
                people a tree has been shared with — never to visitors of a public tree.
              </p>
            </Card>

            <div className="h-6 mb-8 text-sm">
              {busy ? <span className="text-gray-400">Saving…</span>
                : msg ? <span className={msg.ok ? "text-emerald-700" : "text-red-600"}>{msg.text}</span>
                : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
