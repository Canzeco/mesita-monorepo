import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "./env";

/** The browser's only Supabase client: it sends or checks one phone code. A
 *  new one each time, held by nobody, so the session a code gives is gone
 *  from the page once the server has it. */
export function codeClient(): SupabaseClient {
  const { url, publishableKey } = readSupabaseEnv();
  return createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}
