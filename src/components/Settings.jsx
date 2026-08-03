import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, KeyRound, Mail, Download, Trash2, LogOut, Camera } from "lucide-react";
import { supabase } from "../lib/supabase";
import * as api from "../lib/api";
import { downscalePhoto, SOCIAL_PLATFORMS } from "../lib/model";
import { Avatar, Field, TInput, TSelect, Modal } from "./ui";

const Section = ({ title, children }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
    <h3 className="text-sm font-semibold text-gray-700 mb-3">{title}</h3>
    {children}
  </div>
);

const Msg = ({ msg }) => msg ? (
  <p className={`text-sm mb-3 ${msg.ok ? "text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5" : "text-red-600"}`}>{msg.text}</p>
) : null;

export default function Settings({ user }) {
  const navigate = useNavigate();
  const providers = user.app_metadata?.providers || [user.app_metadata?.provider || "email"];

  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [pwMsg, setPwMsg] = useState(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [emMsg, setEmMsg] = useState(null);
  const [emBusy, setEmBusy] = useState(false);

  /* ---- my profile ---- */
  const BLANK = { first_name: "", middle_name: "", last_name: "", gender: "", birth_date: "",
    birth_place: "", occupation: "", bio: "", photo: "", socials: {}, gallery: [] };
  const [profile, setProfile] = useState(null);
  const [pfMsg, setPfMsg] = useState(null);
  const [pfBusy, setPfBusy] = useState(false);
  const [pfPhotoBusy, setPfPhotoBusy] = useState(false);
  const pfPhotoRef = useRef();

  useEffect(() => {
    api.getMyProfile(user)
      .then((row) => setProfile(row ? { ...BLANK, ...row } : { ...BLANK }))
      .catch(() => setProfile({ ...BLANK }));
  }, [user]);

  const pf = (key) => (e) => setProfile((p) => ({ ...p, [key]: e.target.value }));

  const saveProfile = async () => {
    setPfBusy(true); setPfMsg(null);
    try {
      const { user_id, email, ...fields } = profile;
      await api.saveMyProfile(user, fields);
      setPfMsg({ ok: true, text: "Saved — every tree linked to you now shows this." });
    } catch (e) { setPfMsg({ ok: false, text: e.message }); }
    setPfBusy(false);
  };

  /* Uploaded immediately rather than on save: the photo is a file in storage,
     and staging it would mean holding a blob across a form that might never
     be submitted. Save still has to be pressed to record the URL. */
  const onProfilePhoto = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    setPfPhotoBusy(true); setPfMsg(null);
    try {
      const url = await api.uploadProfilePhoto(user, await downscalePhoto(f));
      setProfile((p) => ({ ...p, photo: url }));
    } catch (err) { setPfMsg({ ok: false, text: err.message }); }
    setPfPhotoBusy(false);
  };

  const [exBusy, setExBusy] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [delErr, setDelErr] = useState("");

  const changePassword = async () => {
    if (pw !== pw2) { setPwMsg({ ok: false, text: "Those passwords don't match." }); return; }
    setPwBusy(true); setPwMsg(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setPwBusy(false);
    setPwMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Password updated." });
    if (!error) { setPw(""); setPw2(""); }
  };

  const changeEmail = async () => {
    setEmBusy(true); setEmMsg(null);
    const { error } = await supabase.auth.updateUser({ email: newEmail.trim() });
    setEmBusy(false);
    setEmMsg(error
      ? { ok: false, text: error.message }
      : { ok: true, text: "Confirmation links sent — check both your old and new inboxes to finish the change." });
  };

  const exportAll = async () => {
    setExBusy(true);
    try {
      const trees = await api.listTrees();
      const blob = new Blob(
        [JSON.stringify({ exportedAt: new Date().toISOString(), account: user.email, trees }, null, 2)],
        { type: "application/json" }
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "stemmatix-export.json";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      window.alert("Export failed: " + e.message);
    }
    setExBusy(false);
  };

  const deleteAccount = async () => {
    setDelBusy(true); setDelErr("");
    try {
      const { error } = await supabase.rpc("delete_account");
      if (error) throw error;
      await supabase.auth.signOut(); // App sees no session -> back to landing
    } catch (e) {
      setDelErr(/function .* does not exist/i.test(e.message)
        ? "The server isn't set up for account deletion yet — the site owner needs to run add-delete-account.sql."
        : e.message);
      setDelBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="max-w-2xl mx-auto px-6 py-6">
        <button onClick={() => navigate("/")} className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 mb-4">
          <ChevronLeft size={16} /> Back to my trees
        </button>
        <h1 className="text-2xl font-bold text-gray-800 mb-5">Settings</h1>

        <Section title="Account">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm text-gray-800">{user.email}</div>
              <div className="text-xs text-gray-500 mt-0.5">
                Signs in with {providers.includes("google") ? "Google" : "email & password"}
                {providers.length > 1 ? ` (+${providers.length - 1} more)` : ""}
              </div>
            </div>
            <button onClick={() => supabase.auth.signOut()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700">
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </Section>

        {/* One place to keep your own details. Every tree that has linked a
            node to this email shows them — change the photo once and it
            changes everywhere, instead of relatives each holding a stale copy. */}
        <Section title="My profile">
          <p className="text-xs text-gray-500 mb-3 leading-relaxed">
            Your details as you'd like them shown. Any family tree that has linked a person to{" "}
            <b>{user.email}</b> displays these instead of its own copy, so you only maintain them here.
            Relationships, documents and other people's research notes still belong to each tree.
          </p>

          {profile === null ? (
            <p className="text-sm text-gray-400">Loading…</p>
          ) : (
            <>
              <div className="flex items-center gap-4 mb-4">
                <Avatar p={{ firstName: profile.first_name, lastName: profile.last_name, photo: profile.photo }}
                  size={72} text="text-xl" />
                <div>
                  <button disabled={pfPhotoBusy} onClick={() => pfPhotoRef.current.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
                    <Camera size={14} /> {pfPhotoBusy ? "Uploading…" : profile.photo ? "Change photo" : "Add photo"}
                  </button>
                  {profile.photo && !pfPhotoBusy && (
                    <button onClick={() => setProfile((p) => ({ ...p, photo: "" }))}
                      className="block text-xs text-gray-500 hover:text-red-500 mt-1.5">Remove photo</button>
                  )}
                  <input ref={pfPhotoRef} type="file" accept="image/*" className="hidden" onChange={onProfilePhoto} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
                <Field label="First name"><TInput value={profile.first_name} onChange={pf("first_name")} /></Field>
                <Field label="Middle name"><TInput value={profile.middle_name} onChange={pf("middle_name")} /></Field>
                <Field label="Last name"><TInput value={profile.last_name} onChange={pf("last_name")} /></Field>
                <Field label="Gender">
                  <TSelect value={profile.gender} onChange={pf("gender")}>
                    <option value="">—</option>
                    <option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
                  </TSelect>
                </Field>
                <Field label="Birth date"><TInput type="date" value={profile.birth_date} onChange={pf("birth_date")} /></Field>
                <Field label="Birthplace"><TInput value={profile.birth_place} onChange={pf("birth_place")} /></Field>
                <Field label="Occupation"><TInput value={profile.occupation} onChange={pf("occupation")} /></Field>
              </div>
              <Field label="About you">
                <textarea rows={4} value={profile.bio} onChange={pf("bio")}
                  placeholder="A short blurb — who you are, what you're into…"
                  className="w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
                {SOCIAL_PLATFORMS.map((s) => (
                  <Field key={s.key} label={s.label}>
                    <TInput value={profile.socials?.[s.key] ?? ""} placeholder="@handle or link"
                      onChange={(e) => setProfile((p) => ({ ...p, socials: { ...(p.socials || {}), [s.key]: e.target.value } }))} />
                  </Field>
                ))}
              </div>

              <Msg msg={pfMsg} />
              <button disabled={pfBusy} onClick={saveProfile}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                {pfBusy ? "Saving…" : "Save profile"}
              </button>
            </>
          )}
        </Section>

        <Section title="Change password">
          <p className="text-xs text-gray-500 mb-3">
            {providers.includes("google") && !providers.includes("email")
              ? "You sign in with Google — setting a password here additionally lets you sign in with email + password."
              : "Choose a new password for your account."}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
            <Field label="New password (6+ characters)">
              <TInput type="password" minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="Repeat new password">
              <TInput type="password" minLength={6} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
            </Field>
          </div>
          <Msg msg={pwMsg} />
          <button onClick={changePassword} disabled={pwBusy || pw.length < 6}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50">
            <KeyRound size={14} /> {pwBusy ? "Saving…" : "Update password"}
          </button>
        </Section>

        <Section title="Change email">
          <p className="text-xs text-gray-500 mb-3">
            You'll confirm the change from both inboxes. Heads up: trees shared <i>to</i> your
            current address stay linked to the old email — ask the owner to re-share to the new one.
          </p>
          <Field label="New email address">
            <TInput type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="new@example.com" />
          </Field>
          <Msg msg={emMsg} />
          <button onClick={changeEmail} disabled={emBusy || !newEmail.trim()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
            <Mail size={14} /> {emBusy ? "Sending…" : "Request change"}
          </button>
        </Section>

        <Section title="Your data">
          <p className="text-xs text-gray-500 mb-3">
            Download a JSON copy of every tree you own or that's shared with you — names, dates,
            relationships, and links to photos. Good as a periodic backup, too.
          </p>
          <button onClick={exportAll} disabled={exBusy}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-50">
            <Download size={14} /> {exBusy ? "Preparing…" : "Export all my data"}
          </button>
        </Section>

        <div className="bg-white rounded-xl border border-red-200 p-5 mb-4">
          <h3 className="text-sm font-semibold text-red-700 mb-2">Danger zone</h3>
          <p className="text-xs text-gray-500 mb-3">
            Deleting your account permanently removes every tree you own — including ones you've
            shared with family — and cannot be undone. Export your data first.
          </p>
          <button onClick={() => { setShowDelete(true); setConfirmText(""); setDelErr(""); }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-red-300 text-red-600 rounded-lg hover:bg-red-50">
            <Trash2 size={14} /> Delete my account
          </button>
        </div>
      </div>

      {showDelete && (
        <Modal title="Delete account — are you sure?" onClose={() => !delBusy && setShowDelete(false)}>
          <p className="text-sm text-gray-600 mb-2">
            This deletes your account <b>{user.email}</b> and <b>every tree you own</b>, for you and
            everyone you've shared them with. There is no undo.
          </p>
          <Field label={'Type DELETE to confirm'}>
            <TInput value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoFocus />
          </Field>
          {delErr && <p className="text-sm text-red-600 mb-3">{delErr}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowDelete(false)} disabled={delBusy}
              className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
            <button onClick={deleteAccount} disabled={delBusy || confirmText !== "DELETE"}
              className="px-4 py-1.5 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-40">
              {delBusy ? "Deleting…" : "Permanently delete"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
