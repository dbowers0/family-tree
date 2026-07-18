import { useState } from "react";
import { Users } from "lucide-react";
import { supabase } from "../lib/supabase";
import { Field, TInput } from "./ui";

export default function Auth() {
  const [mode, setMode] = useState("signin"); // signin | signup
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(""); setNotice("");
    if (mode === "forgot") {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      if (error) setErr(error.message);
      else setNotice("Reset link sent — check your email, follow the link, and you'll be asked to choose a new password.");
    } else if (mode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) {
        if (/already registered/i.test(error.message)) {
          setErr("An account with this email already exists — use Sign in instead.");
          setMode("signin");
        } else setErr(error.message);
      } else if (!data.session) {
        setNotice("Account created — check your email to confirm, then sign in.");
      }
      // if a session exists, App detects it and signs the user straight in
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        setErr(error.message === "Invalid login credentials"
          ? "Invalid email or password. If you don't have an account yet, use Create account below."
          : error.message);
      }
    }
    setBusy(false);
  };

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center p-6">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm w-full max-w-sm p-8">
        <div className="w-12 h-12 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-4">
          <Users size={24} />
        </div>
        <h1 className="text-xl font-bold text-gray-800 mb-1">Family Tree</h1>
        <p className="text-sm text-gray-500 mb-6">
          {mode === "signin" ? "Sign in to see your family trees."
            : mode === "signup" ? "Create an account — takes ten seconds."
            : "Enter your email and we'll send you a password-reset link."}
        </p>
        <form onSubmit={submit}>
          <Field label="Email address">
            <TInput type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoFocus />
          </Field>
          {mode !== "forgot" && (
            <Field label={mode === "signup" ? "Choose a password (6+ characters)" : "Password"}>
              <TInput type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "signup" ? "new-password" : "current-password"} />
            </Field>
          )}
          {err && <p className="text-sm text-red-600 mb-3">{err}</p>}
          {notice && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-3">{notice}</p>}
          <button type="submit" disabled={busy || !email.trim() || (mode !== "forgot" && password.length < 6)}
            className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-medium disabled:opacity-50">
            {busy ? "Working…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
          </button>
        </form>
        {mode === "signin" && (
          <button onClick={() => { setMode("forgot"); setErr(""); setNotice(""); }}
            className="w-full mt-3 text-sm text-gray-500 hover:underline">
            Forgot password?
          </button>
        )}
        <button
          onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setErr(""); setNotice(""); }}
          className="w-full mt-2 text-sm text-blue-600 hover:underline">
          {mode === "signin" ? "New here? Create account" : mode === "signup" ? "Already have an account? Sign in" : "Back to sign in"}
        </button>
      </div>
    </div>
  );
}
