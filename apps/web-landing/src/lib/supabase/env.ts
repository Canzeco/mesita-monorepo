// The two public values the guest web reads (MESITA-6434): the project URL and
// its publishable key. Both ship to the browser and are safe there; the app
// holds no server secret and no session. Read at call time, not module load,
// so a build without them still collects page data.
export function supabaseEnv(): { url: string; publishableKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. " +
        "Set both in the Vercel project (Settings → Environment Variables) and in .env.local.",
    );
  }
  return { url, publishableKey };
}

// A visitor here can never sign in (MESITA-6431): no session is kept, read
// from the URL or refreshed, so every call carries the publishable key only.
export const NO_SESSION = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
} as const;
