import { useState, useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { supabase } from "./lib/supabase";
import Auth from "./components/Auth";
import Home from "./components/Home";
import TreeView from "./components/TreeView";

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = loading

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400">Loading…</div>;
  }
  if (!session) return <Auth />;

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home user={session.user} />} />
        <Route path="/tree/:id" element={<TreeView user={session.user} />} />
      </Routes>
    </BrowserRouter>
  );
}
