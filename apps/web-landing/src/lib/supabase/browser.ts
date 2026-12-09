import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { NO_SESSION, supabaseEnv } from "./env";

// The browser's one client (imported from the old guest web, MESITA-6434):
// publishable key only, no cookie and no session path.
let client: SupabaseClient | null = null;

export function browserSupabase(): SupabaseClient {
  if (!client) {
    const { url, publishableKey } = supabaseEnv();
    client = createClient(url, publishableKey, NO_SESSION);
  }
  return client;
}
