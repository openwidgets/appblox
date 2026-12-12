import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function StudioPage() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return <main className="shell"><nav className="nav"><a className="brand" href="/">AppBlox</a><span>Creator workspace</span></nav><section className="hero"><p className="eyebrow">PRIVATE WORKSPACE</p><h1>Creator studio</h1><p className="intro">Signed in as {user.email ?? "AppBlox user"}. The creator tools and app publishing workflow are being built next.</p></section></main>;
}
