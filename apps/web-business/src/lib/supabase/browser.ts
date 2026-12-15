import { createBrowserClient } from "@supabase/ssr";
import { readSupabaseEnv } from "./env";

// Browser Supabase client. Picks up session from cookies set by the
// server-side flow. Reads env at call time.
export function createBrowserSupabase() {
  const { url, publishableKey } = readSupabaseEnv();
  return createBrowserClient(url, publishableKey);
}

let shared: ReturnType<typeof createBrowserSupabase> | null = null;

/** The tab's one client, for Realtime (MESITA-5806): one socket per tab,
 *  whatever the page. It never reads a table; screens read through the
 *  Edge Functions. */
export function browserSupabase() {
  shared ??= createBrowserSupabase();
  return shared;
}
