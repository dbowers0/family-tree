import { useState } from "react";
import { KeyRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { Field, TInput } from "./ui";

export default function ResetPassword({ onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (pw !== pw2) { setErr("Those passwords don't match."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setErr(error.message);
    else onDone();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-sky-50 flex items-center justify-center p-6">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-lg w-full max-w-sm p-8">
        <div className="flex items-center gap-2.5 mb-6">
          <img src="/favicon.svg" alt="" className="w-8 h-8" />
          <span className="text-lg font-bold text-gray-900 tracking-tight">Stemmatix</span>
        </div>
        <div className="w-12 h-12 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-4">
          <KeyRound size={24} />
        </div>
        <h1 className="text-xl font-bold text-gray-800 mb-1">Choose a new password</h1>
        <p className="text-sm text-gray-500 mb-6">You followed a reset link — set a new password for your account below.</p>
        <form onSubmit={submit}>
          <Field label="New password (6+ characters)">
            <TInput type="password" required minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="new-password" />
          </Field>
          <Field label="Repeat new password">
            <TInput type="password" required minLength={6} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
          </Field>
          {err && <p className="text-sm text-red-600 mb-3">{err}</p>}
          <button type="submit" disabled={busy || pw.length < 6}
            className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-medium disabled:opacity-50">
            {busy ? "Saving…" : "Save new password"}
          </button>
        </form>
      </div>
    </div>
  );
}
