import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { decodeShareClaim, SHARE_COOKIE } from "@/lib/share-code";
import { createServerSupabase } from "@/lib/supabase/server";
import { apiConsumerSigninPhone } from "@/lib/api/auth";
import { rollHomePath } from "@/lib/routes/map";
import { href } from "@/lib/routes/href";
import { safeNextPath, withNext } from "@/lib/auth-redirect";
import { errMsg } from "@/lib/utils";
import { clearSessionHref, isTransientAuthError } from "@/lib/stale-session";

// Post-sign-in router. The sign-in surface redirects here. We:
//
//   1. Call the consumer post-sign-in EF (stamps app_metadata.role,
//      lazy-creates the profile row).
//   2. Decide where to send the user — /onboard if the profile row is
//      missing required fields, Home otherwise: a rolled tab, in one hop
//      (MESITA-5436).
//
// Why a dedicated server page: it runs server-side with the session
// cookie, so the EF call carries the freshly-issued JWT and any errors
// land in our SSR error path instead of leaking to the client.

export const dynamic = "force-dynamic";

export default async function PostSigninPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  const params = await searchParams;
  const explicitNext = safeNextPath(params.next);
  if (!user) {
    // MESITA-3590: a cookie naming a deleted user looped `/` ↔ here. Clear
    // it in the Route Handler (a page cannot write cookies); an Auth outage
    // goes to the error page rather than looping or signing anyone out.
    if (isTransientAuthError(userError)) throw userError;
    redirect(clearSessionHref(explicitNext));
  }

  let consumerResult: Awaited<
    ReturnType<typeof apiConsumerSigninPhone>
  > | null = null;
  try {
    // MESITA-5060: the share link this browser opened, if any.
    const share = decodeShareClaim((await cookies()).get(SHARE_COOKIE)?.value);
    consumerResult = await apiConsumerSigninPhone(supabase, share);
  } catch (err) {
    console.error(
      "[post-signin] consumer-phone-signin:",
      errMsg(err, "signin failed"),
    );
  }
  // Onboarding wins over the deep link, but doesn't eat it: an unfinished
  // profile goes to /onboard carrying the target, and the form sends them
  // on once it's saved. Sending them to the target first only bounced them
  // back off the (shell) gate with the destination already lost.
  if (!consumerResult?.onboarded) {
    // Onboarding is Sign's second step now (MESITA-4246).
    redirect(withNext(href("sign"), explicitNext));
  }
  redirect(explicitNext ?? rollHomePath());
}
