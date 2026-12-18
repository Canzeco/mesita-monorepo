import { Outfit } from "next/font/google";
import { SignIn } from "@/components/auth/SignIn";
import { PublicI18n } from "@/i18n/I18nProvider";
import { consoleTexts } from "@/i18n/server-texts";

// The Business app's front door: the sign-in, no landing (MESITA-6857, Pato
// 2026-12-13: "business.mesita.ai should not have landing. its a direct sign
// page"; the landing of MESITA-3663 is gone). Google
// accounts only (Pato, 2026-11-02, MESITA-3105): owners and Mesita staff both
// sign in with Google, and every business-* door refuses any other
// session (`google_only`).
//
//   no session → the sign-in: one Google button.
//   session    → /auth/post-signin, which routes to the place or the claim;
//                the proxy sends it there (lib/supabase/middleware.ts), with
//                `next`, so this page reads no session (MESITA-5898).
//
// `next` (a deep link, e.g. the consumer app's "Is this your business?") is
// parked in a short cookie by the edge wall, because the OAuth callback
// cannot carry it.
//
// STATIC (MESITA-5898): no cookie, header or search param is read on the
// server here. The page is built again at most once a minute, with the
// texts an admin changed (MESITA-7424). The words render in English and
// PublicI18n switches them to the choice saved on this browser.
//
// The word "Mesita" in Outfit, as the console's rail and the consumer app
// write it.
const display = Outfit({ subsets: ["latin"], weight: ["700"] });

export const revalidate = 60;

export default async function SignInPage() {
  return (
    <PublicI18n texts={await consoleTexts()}>
      <SignIn display={display.className} />
    </PublicI18n>
  );
}
