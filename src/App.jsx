import { useState, useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { supabase } from "./lib/supabase";
import Auth from "./components/Auth";
import Home from "./components/Home";
import TreeView from "./components/TreeView";
import ResetPassword from "./components/ResetPassword";
import Settings from "./components/Settings";
import TreeSettings from "./components/TreeSettings";
import ThreadsPage from "./components/ThreadsPage";
import MyProfile from "./components/MyProfile";

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = loading
  const [recovery, setRecovery] = useState(false); // arrived via a password-reset link

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400">Loading…</div>;
  }
  if (!session) return <Auth />;
  if (recovery) return <ResetPassword onDone={() => setRecovery(false)} />;

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home user={session.user} />} />
        <Route path="/tree/:id" element={<TreeView user={session.user} />} />
        <Route path="/tree/:id/settings" element={<TreeSettings user={session.user} />} />
        <Route path="/tree/:id/threads" element={<ThreadsPage user={session.user} />} />
        <Route path="/profile" element={<MyProfile user={session.user} />} />
        <Route path="/settings" element={<Settings user={session.user} />} />
      </Routes>
    </BrowserRouter>
  );
}
