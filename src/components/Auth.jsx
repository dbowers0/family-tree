import { useState } from "react";
import { Network, ImagePlus, Share2, User } from "lucide-react";
import { supabase } from "../lib/supabase";
import { Field, TInput } from "./ui";

const FEATURES = [
  {
    icon: Network,
    title: "As many trees as your family needs",
    text: "Mom's side, dad's side, the in-laws — separate trees, one account, no limits on how your family is shaped.",
  },
  {
    icon: Share2,
    title: "You decide exactly who's invited",
    text: "Share each tree with the relatives you choose, as viewers or editors. Your family stays private until you say otherwise.",
  },
  {
    icon: User,
    title: "A page for every person",
    text: "Each relative gets their own profile — photos, life story, milestones — written by the people who knew them best.",
  },
  {
    icon: ImagePlus,
    title: "Scrapbooks that stay with the person",
    text: "Attach albums to anyone: graduations, reunions, Sunday dinners. Memories live where they belong, not lost in a camera roll.",
  },
];

const GoogleMark = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.87-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A11.99 11.99 0 0 0 12 24z" />
    <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.57.38-2.29v-3.1H1.29a12 12 0 0 0 0 10.78l4-3.1z" />
    <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.6 4.58 1.79l3.44-3.44C17.94 1.19 15.23 0 12 0A11.99 11.99 0 0 0 1.29 6.61l4 3.1C6.23 6.88 8.88 4.77 12 4.77z" />
  </svg>
);

export default function Auth() {
  const [mode, setMode] = useState("signin"); // signin | signup | forgot
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const signInWithGoogle = async () => {
    setErr("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) setErr(error.message);
  };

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
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-white to-sky-50 flex flex-col">
      <div className="flex-1 flex flex-col lg:flex-row items-center justify-center gap-10 lg:gap-20 px-6 py-10 max-w-6xl mx-auto w-full">

        {/* Hero */}
        <div className="max-w-lg w-full">
          <div className="flex items-center gap-3 mb-8">
            <img src="/favicon.svg" alt="" className="w-10 h-10" />
            <span className="text-2xl font-bold text-gray-900 tracking-tight">Stemmatix</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 leading-tight mb-4">
            Your family's story, all in one place.
          </h1>
          <p className="text-gray-600 leading-relaxed mb-8">
            The tree you build together, the memories you keep, and the
            people you share them with.
          </p>
          <div className="space-y-5 hidden sm:block">
            {FEATURES.map((f) => (
              <div key={f.title} className="flex gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                  <f.icon size={18} />
                </div>
                <div>
                  <div className="text-sm font-semibold text-gray-800">{f.title}</div>
                  <div className="text-sm text-gray-500 leading-relaxed">{f.text}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Auth card */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-lg w-full max-w-sm p-8 flex-shrink-0">
          <h2 className="text-lg font-bold text-gray-800 mb-1">
            {mode === "signin" ? "Welcome back" : mode === "signup" ? "Create your account" : "Reset your password"}
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            {mode === "signin" ? "Sign in to see your family."
              : mode === "signup" ? "Takes ten seconds — no card, no spam."
              : "Enter your email and we'll send you a reset link."}
          </p>

          {mode !== "forgot" && (
            <>
              <button onClick={signInWithGoogle}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 text-sm font-medium text-gray-700 mb-4">
                <GoogleMark /> Continue with Google
              </button>
              <div className="flex items-center gap-3 mb-4">
                <div className="flex-1 h-px bg-gray-200" />
                <span className="text-xs text-gray-400">or</span>
                <div className="flex-1 h-px bg-gray-200" />
              </div>
            </>
          )}

          <form onSubmit={submit}>
            <Field label="Email address">
              <TInput type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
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
              className="w-full px-4 py-2 bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 text-sm font-medium disabled:opacity-50">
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
            className="w-full mt-2 text-sm text-emerald-700 hover:underline font-medium">
            {mode === "signin" ? "New here? Create account" : mode === "signup" ? "Already have an account? Sign in" : "Back to sign in"}
          </button>
        </div>
      </div>

      <footer className="text-center text-xs text-gray-500 pb-6 px-6">
        Private by default — only people you invite can see your family · © 2026 Stemmatix
      </footer>
    </div>
  );
}
