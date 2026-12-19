import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getIdentityCached } from "@/lib/identity";
import { BusinessShell } from "@/components/shell/BusinessShell";
import { initialsOf } from "@/lib/initials";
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
  const supabase = await createServerSupabase();
  const [
    {
      data: { user },
    },
    identity,
    language,
    texts,
  ] = await Promise.all([supabase.auth.getUser(), getIdentityCached(), getConsoleLanguage(), consoleTexts()]);
  if (!user) redirect("/");

  if (!identity.ok && identity.code === "google_only") redirect("/auth/signout?error=google_only");
  const places = identity.ok
    ? identity.data.places
      .filter((p) => p.state === "owner")
      // MESITA-5865: whether each place is onboarded, so the menu's Payments
      // row is right from the first frame and on /places and /account.
      .map((p) => ({ id: p.place_id, name: p.name, photo: p.photo, role: p.role, onboarded: p.onboarded, organizationId: p.organization_id }))
    : [];
  const isSuperAdmin = identity.ok && identity.data.isSuperAdmin;
  // The Account row's face (MESITA-6846): Google's photo, else the initials
  // of Google's name or of the email.
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const text = (k: string) => {
    const v = meta[k];
    return typeof v === "string" && v ? v : null;
  };
  const face = { photo: text("avatar_url") ?? text("picture"), initials: initialsOf(text("full_name") ?? text("name"), user.email ?? null) };

  // MESITA-5825/5898: the console's language, read here and only here, so
  // the public routes stay static; each new answer (a router.refresh) moves
  // the provider with no reload.
  return (
    <I18nProvider answer={language} texts={texts}>
      <BusinessShell
        places={places}
        isSuperAdmin={isSuperAdmin}
        // MESITA-6544: the Bids row and its live badge only with `bids` on.
        organizations={identity.ok ? identity.data.organizations : null}
        bids={identity.ok && identity.data.flags.bids === true}
        face={face}
      >
        {children}
      </BusinessShell>
    </I18nProvider>
  );
}
