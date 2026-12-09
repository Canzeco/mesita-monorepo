import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { NO_SESSION, supabaseEnv } from "./env";

// A server render's client (imported from the old guest web, MESITA-6434).
// No cookies: the visitor is always anonymous, so a server read and a browser
// read are the same call with the same publishable key.
export function serverSupabase(): SupabaseClient {
  const { url, publishableKey } = supabaseEnv();
  return createClient(url, publishableKey, NO_SESSION);
}
