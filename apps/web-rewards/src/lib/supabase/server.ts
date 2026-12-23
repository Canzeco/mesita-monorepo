import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./cookies";
import { readSupabaseEnv } from "./env";

/** The server's Supabase client, holding the guest's session cookies. */
export async function createServerSupabase() {
  const { url, publishableKey } = readSupabaseEnv();
  const store = await cookies();
  return createServerClient(url, publishableKey, {
    cookieOptions: SESSION_COOKIE,
    cookies: {
      getAll: () => store.getAll(),
      setAll(toSet) {
        // A Server Component cannot write cookies; the proxy refreshed them
        // before it ran.
        try {
          for (const { name, value, options } of toSet) store.set(name, value, options);
        } catch {
          // intentionally empty
        }
      },
    },
  });
}

export type ServerSupabase = Awaited<ReturnType<typeof createServerSupabase>>;
