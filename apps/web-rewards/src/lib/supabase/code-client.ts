import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "./env";

// The browser's only Supabase client: it sends and checks a phone code and
// keeps nothing. No storage, no refresh, no session read from the address.
let client: SupabaseClient | null = null;

export function codeClient(): SupabaseClient {
  if (!client) {
    const { url, publishableKey } = readSupabaseEnv();
    client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  }
  return client;
}
