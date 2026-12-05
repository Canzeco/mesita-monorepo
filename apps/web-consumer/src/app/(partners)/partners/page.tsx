import { appleSignInOn } from "@/lib/auth-providers";
import { PartnersStripe } from "./PartnersConsole";
import { PartnersSignIn } from "./PartnersSignIn";
import { partnerSignedIn } from "./partner-session";

// partners.mesita.ai's `/` (MESITA-5772, MESITA-5788). Signed out: what the
// program is and the app's own ways in, back to this host. Signed in: the
// console's first entry, Stripe (PartnersStripe), with the other three
// (Code, Purchases, Payouts) one tap away in its row of tabs. Each says
// "coming soon" while the server's `genesis_partners` is off.

export const dynamic = "force-dynamic";

type Params = { searchParams: Promise<{ error?: string }> };

export default async function PartnersPage({ searchParams }: Params) {
  const params = await searchParams;
  if (!(await partnerSignedIn())) {
    return <PartnersSignIn oauthFailed={params.error === "oauth"} appleOn={await appleSignInOn()} />;
  }
  return <PartnersStripe />;
}
