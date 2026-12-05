import { Outfit } from "next/font/google";
import { Landing } from "@/components/auth/Landing";
import { PublicI18n } from "@/i18n/I18nProvider";

// The Business app's front door, a landing before sign-in (Pato, MESITA-3663:
// "generate also the pre-auth landing for the business console"). Google
// accounts only (Pato, 2026-11-02, MESITA-3105): owners and Mesita staff both
// sign in with Google, and every business-* door refuses any other
// session (`google_only`).
//
//   no session → the landing, its buttons all Google sign-in.
//   session    → /auth/post-signin, which routes to the place or the claim;
//                the proxy sends it there (lib/supabase/middleware.ts), with
//                `next`, so this page reads no session (MESITA-5898).
//
// `next` (a deep link, e.g. the consumer app's "Is this your business?") is
// parked in a short cookie by the edge wall, because the OAuth callback
// cannot carry it.
//
// STATIC (MESITA-5898): no cookie, header or search param is read on the
// server here, so the page is built once. The words render in English and
// PublicI18n switches them to the choice saved on this browser.
//
// THE HEADLINE IS MESITA'S OWN. Pato asked for inKind Capital's slogan
// ("Capital that comes with customers"); that line is a competitor's own
// headline, so the page says the same idea in its own words. Every claim
// is one the product makes today: guests prepay with a bonus, the payment
// goes to the place's own Stripe account, the credit spends only there.
//
// THE WAY IN (MESITA-5769): the page says what happens after the button.
// "Getting started" lists the three steps every later screen counts
// (OnboardingSteps): sign in, find your place, prove it's yours. The hero's
// button and the getting-started button are the same Google sign-in, so
// both say "Sign in with Google"; the header's is the short "Sign in" that
// fits beside the wordmark at 375 px. Sentences come from the catalogs
// (signin.*); buttons stay English.

// The word "Mesita" in Outfit, as the console's rail and the consumer app
// write it; the headline in its heaviest cut.
const display = Outfit({ subsets: ["latin"], weight: ["700", "800"] });

export default function SignInPage() {
  return (
    <PublicI18n>
      <Landing display={display.className} />
    </PublicI18n>
  );
}
