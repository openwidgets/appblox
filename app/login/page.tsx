import { LoginButtons } from "@/components/LoginButtons";

export default function LoginPage() {
  return <main className="authShell"><section className="authCard"><a className="brand" href="/">AppBlox</a><h1>Welcome back</h1><p>Sign in to continue to your creator workspace.</p><LoginButtons/><small>Authentication is handled by your configured Supabase project. Configure OAuth providers and redirect URLs before use.</small></section></main>;
}
