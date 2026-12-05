import { createServerSupabase } from "@/lib/supabase/server";
import { appleSignInOn } from "@/lib/auth-providers";
import { PartnersConsole } from "./PartnersConsole";
import { PartnersSignIn } from "./PartnersSignIn";

// partners.mesita.ai's one page (MESITA-5772). Signed out: what the program
// is and the app's own ways in, back to this host. Signed in: the console,
// Stripe then the code (PartnersConsole), which says "coming soon" while the
// server's `genesis_partners` is off. The purchases and payouts come next.

export const dynamic = "force-dynamic";

type Params = { searchParams: Promise<{ error?: string }> };

export default async function PartnersPage({ searchParams }: Params) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const params = await searchParams;

  if (!user || user.is_anonymous) {
    return <PartnersSignIn oauthFailed={params.error === "oauth"} appleOn={await appleSignInOn()} />;
  }
  return <PartnersConsole />;
}
