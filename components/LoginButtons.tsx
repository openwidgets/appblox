"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useState } from "react";

export function LoginButtons() {
  const [busy, setBusy] = useState<string | null>(null);
  async function signIn(provider: "google" | "github") {
    setBusy(provider);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) { setBusy(null); return; }
    const supabase = createBrowserClient(url, anonKey);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback` }
    });
    if (error) setBusy(null);
  }
  return <div className="loginActions">
    <button disabled={!!busy} onClick={() => signIn("google")}>{busy === "google" ? "Connecting…" : "Continue with Google"}</button>
    <button disabled={!!busy} onClick={() => signIn("github")}>{busy === "github" ? "Connecting…" : "Continue with GitHub"}</button>
    <style jsx>{`.loginActions{display:grid;gap:12px}.loginActions button{padding:14px 18px;border:1px solid #30364a;border-radius:10px;background:#171b2a;color:#f5f6fb;font-weight:650;cursor:pointer}.loginActions button:disabled{opacity:.6;cursor:wait}`}</style>
  </div>;
}
