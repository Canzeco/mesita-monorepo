import { redirect } from "next/navigation";
import { getPersonCached } from "@/lib/person";
import { getIdentityCached } from "@/lib/identity";
import { BusinessShell } from "@/components/shell/BusinessShell";
import { I18nProvider } from "@/i18n/I18nProvider";
import { getConsoleLanguage } from "@/i18n/server";
import { consoleTexts } from "@/i18n/server-texts";

// The wall (MESITA-3103): a session, then one identity read for the frame.
// Each place's data is still asked of the server per place.
export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  // Both at once (MESITA-5466): the session check and the identity read used
  // to wait for each other. The proxy has already refreshed the session
  // (getClaims), so the two clients do not race a refresh; the identity read
  // never throws (Result), and a signed-out caller is still sent away by the
  // getUser answer before identity is looked at.
  // Who is signed in, on top of the menu's More (MESITA-7465) and on Account.
  const [person, identity, language, texts] = await Promise.all([getPersonCached(), getIdentityCached(), getConsoleLanguage(), consoleTexts()]);
  if (!person) redirect("/");

  if (!identity.ok && identity.code === "google_only") redirect("/auth/signout?error=google_only");
  const places = identity.ok
    ? identity.data.places
      .filter((p) => p.state === "owner")
      // MESITA-5865: whether each place is onboarded, so the menu's Payments
      // row is right from the first frame and on /places and /account.
      .map((p) => ({ id: p.place_id, name: p.name, photo: p.photo, role: p.role, onboarded: p.onboarded }))
    : [];
  const isSuperAdmin = identity.ok && identity.data.isSuperAdmin;

  // MESITA-5825/5898: the console's language, read here and only here, so
  // the public routes stay static; each new answer (a router.refresh) moves
  // the provider with no reload.
  return (
    <I18nProvider answer={language} texts={texts}>
      <BusinessShell
        places={places}
        isSuperAdmin={isSuperAdmin}
        offered={identity.ok && identity.data.offered}
        // MESITA-6544: the Bids row and its live badge only with `bids` on.
        bids={identity.ok && identity.data.flags.bids === true}
        // MESITA-7762: Activity's Funding only with `special_vouchers` on.
        advances={identity.ok && identity.data.flags.special_vouchers === true}
        // MESITA-8067: Loyalty's Notifications only with `place_notices` on.
        notices={identity.ok && identity.data.flags.place_notices === true}
        // MESITA-7700: a capability that is off has no row and no page.
        capabilities={identity.ok ? identity.data.capabilities : undefined}
        // MESITA-7708: Rewards opens early at Mesita's test places.
        rewardsTestPlaces={identity.ok ? identity.data.rewardsTestPlaces : undefined}
        person={person}
      >
        {children}
      </BusinessShell>
    </I18nProvider>
  );
}
