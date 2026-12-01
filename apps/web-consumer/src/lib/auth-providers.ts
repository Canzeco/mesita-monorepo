// Can the web sign in with Apple? (MESITA-5404.) Two things must hold:
// Supabase's Apple provider is on (Auth's public settings, read at most
// every five minutes; any failure reads as off), and APPLE_WEB_SIGNIN is
// "on". The provider alone is not enough since MESITA-5405: the iPhone app
// signs in with Apple natively, by its bundle ids, with no client secret,
// and the web's redirect flow needs the Services ID and key on top. Set the
// variable on Vercel once those are saved in Supabase.
export async function appleSignInOn(): Promise<boolean> {
  if (process.env.APPLE_WEB_SIGNIN !== "on") return false;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return false;
  try {
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: key },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { external?: { apple?: boolean } };
    return body.external?.apple === true;
  } catch {
    return false;
  }
}
