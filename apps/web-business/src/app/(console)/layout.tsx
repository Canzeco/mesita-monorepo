import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getIdentityCached } from "@/lib/identity";
import { BusinessShell } from "@/components/shell/BusinessShell";
import { I18nProvider } from "@/i18n/I18nProvider";
import { getConsoleLanguage } from "@/i18n/server";

// The wall (MESITA-3103): a session, then one identity read for the frame.
// Each place's data is still asked of the server per place.
export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  // Both at once (MESITA-5466): the session check and the identity read used
  // to wait for each other. The proxy has already refreshed the session
  // (getClaims), so the two clients do not race a refresh; the identity read
  // never throws (Result), and a signed-out caller is still sent away by the
  // getUser answer before identity is looked at.
  const supabase = await createServerSupabase();
  const [
    {
      data: { user },
    },
    identity,
    language,
  ] = await Promise.all([supabase.auth.getUser(), getIdentityCached(), getConsoleLanguage()]);
  if (!user) redirect("/");

  if (!identity.ok && identity.code === "google_only") redirect("/auth/signout?error=google_only");
  const places = identity.ok
    ? identity.data.places
      .filter((p) => p.state === "owner")
      // MESITA-5865: each place's Manage gate, so the menu lists Onboard or
      // Offers and Credit from the first frame and on /places and /account.
      .map((p) => ({ id: p.place_id, name: p.name, photo: p.photo, role: p.role, onboarded: p.onboarded }))
    : [];
  const isSuperAdmin = identity.ok && identity.data.isSuperAdmin;

  // MESITA-5825/5898: the console's language, read here and only here, so
  // the public routes stay static; each new answer (a router.refresh) moves
  // the provider with no reload.
  return (
    <I18nProvider answer={language}>
      <BusinessShell
        places={places}
        isSuperAdmin={isSuperAdmin}
        // MESITA-5597: the Onboard row shows only while the server says its flag is on.
        onboard={identity.ok && identity.data.flags.genesis_onboard === true}
        // MESITA-6544: the Bids row and its live badge only with `bids` on.
        bids={identity.ok && identity.data.flags.bids === true}
      >
        {children}
      </BusinessShell>
    </I18nProvider>
  );
}
