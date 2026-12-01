// Is Supabase's Apple provider on? (MESITA-5404.) Sign shows Continue with
// Apple only then, so the button appears by itself once the Apple Services
// ID and key are saved in Supabase, and never leads to a provider error
// before. Auth's public settings answer it; read at most every five
// minutes, and any failure reads as off.
export async function appleSignInOn(): Promise<boolean> {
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
