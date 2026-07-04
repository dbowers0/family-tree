import { useState } from "react";
import { Users, Mail } from "lucide-react";
import { supabase } from "../lib/supabase";
import { Field, TInput } from "./ui";

export default function Auth() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (e) => {
    e.preventDefault();
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) setErr(error.message);
    else setSent(true);
  };

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm w-full max-w-sm p-8">
        <div className="w-12 h-12 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-4">
          <Users size={24} />
        </div>
        <h1 className="text-xl font-bold text-gray-800 mb-1">Family Tree</h1>
        <p className="text-sm text-gray-500 mb-6">Sign in with your email — we'll send you a magic link, no password needed.</p>
        {sent ? (
          <div className="flex items-start gap-3 bg-emerald-50 border border-emerald-200 rounded-lg p-4">
            <Mail size={18} className="text-emerald-600 mt-0.5 flex-shrink-0" />
            <p className="text-sm text-emerald-800">Check <b>{email}</b> for a sign-in link, then come back here.</p>
          </div>
        ) : (
          <form onSubmit={send}>
            <Field label="Email address">
              <TInput type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoFocus />
            </Field>
            {err && <p className="text-sm text-red-600 mb-3">{err}</p>}
            <button type="submit" disabled={busy || !email.trim()}
              className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-medium disabled:opacity-50">
              {busy ? "Sending…" : "Send magic link"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
