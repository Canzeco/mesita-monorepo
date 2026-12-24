import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useSyncExternalStore } from "react";

import { useSession } from "@/features/auth";
import { supabase } from "@/lib/supabase";

// GOOGLE ON THIS ACCOUNT (docs/mobile-app/business-side.md): Business takes
// an account with a Google or an email-code identity (access/door.ts). A
// guest who signed in with Apple or a phone links Google to the same account (manual linking is on, MESITA-6343): one user, two
// sides, and switching sides never switches accounts.

let providers: string[] | null = null;
let readFor: string | null | undefined;
const listeners = new Set<() => void>();

/** Reads the account's providers from the session on this device again
 *  (after a link). */
function rereadProviders(): void {
  void supabase.auth.getSession().then(({ data }) => {
    const user = data.session?.user;
    const listed: unknown = user?.app_metadata?.providers;
    const fromIdentities = (user?.identities ?? []).map((i) => i.provider);
    providers = [...new Set([...(Array.isArray(listed) ? listed.map(String) : []), ...fromIdentities])];
    listeners.forEach((fn) => fn());
  });
}

/** The account's sign-in providers; null while they are read. */
export function useProviders(): string[] | null {
  const { guestId } = useSession();
  const now = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    () => providers,
  );
  useEffect(() => {
    if (readFor === guestId) return;
    readFor = guestId;
    providers = null;
    listeners.forEach((fn) => fn());
    rereadProviders();
  }, [guestId]);
  return now;
}

/** What linking ended in: linked (null), the sheet was closed, the Google
 *  account belongs to another Mesita user, or a refusal. */
type LinkOutcome = null | "cancelled" | "taken" | Error;

/** Supabase's linkIdentity in the system's browser sheet, the way
 *  signInWithGoogle signs in (PKCE: the sheet comes back with a code). */
export async function linkGoogle(): Promise<LinkOutcome> {
  const redirectTo = Linking.createURL("auth/callback");
  const { data, error } = await supabase.auth.linkIdentity({
    provider: "google",
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error) return error;
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== "success") return "cancelled";
  const back = new URL(result.url);
  const code = back.searchParams.get("code");
  if (!code) {
    const said = `${back.searchParams.get("error_code") ?? ""} ${back.searchParams.get("error_description") ?? ""}`;
    return /identity_already_exists|already.*(linked|exists)/i.test(said) ? "taken" : new Error(said.trim() || "google");
  }
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error) return /identity_already_exists/i.test(exchanged.error.message) ? "taken" : exchanged.error;
  await supabase.auth.refreshSession().catch(() => undefined);
  rereadProviders();
  return null;
}
