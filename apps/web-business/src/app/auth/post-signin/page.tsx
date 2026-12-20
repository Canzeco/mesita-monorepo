import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getIdentity } from "@/lib/api/identity";
import { safeNextPath } from "@/lib/safe-next";
import { flagOn } from "@/lib/identity";
import { NAME_ORGANIZATION, PLACES, placeHomeHref } from "@/lib/routes";

// Where every sign-in lands (MESITA-3103). business-identity-get creates
// the owner's account on a first Google sign-in, then we route:
//   an organization of yours never named → /welcome first, which asks its
//   name (MESITA-7552, Pato: "when onboarding, user creating account, ask
//   name of org") and comes back here with `next`;
//   a deep link (`next`: the proxy's, or the one auth/callback took from the
//   mb_next cookie and cleared, MESITA-6035) → there;
//   one place they run → its first page (placeHomeHref);
//   several, none, or staff → Places, whose search claims or opens a place.

// No loading.tsx here (MESITA-6867): a loading boundary makes Next stream a
// shell first, so redirect() turns into a client hop after a "Signing you
// in…" screen paints, on every signed-in visit to `/`. Without it the answer
// is a plain 307 before anything draws.
export const dynamic = "force-dynamic";

export default async function PostSigninPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // Not back to `/` (MESITA-5898): the proxy sends `/` with a session cookie
  // here, so a cookie whose session the server no longer takes would bounce
  // between the two. Sign-out clears it and lands on the sign-in page.
  if (!user) redirect("/auth/signout");

  const params = await searchParams;
  const next = safeNextPath(params.next);

  const identity = await getIdentity();
  // A session that is not a Google account (a phone sign-in) is refused by
  // every Business door (MESITA-3105): end it and say why.
  if (!identity.ok && identity.code === "google_only") redirect("/auth/signout?error=google_only");
  const own = identity.ok ? identity.data.organizations?.find((o) => o.owner) : undefined;
  if (own?.named === false) redirect(`${NAME_ORGANIZATION}${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  if (next) redirect(next);
  if (!identity.ok) redirect(PLACES);
  const owned = identity.data.places.filter((p) => p.state === "owner");
  if (owned.length === 1) redirect(placeHomeHref(owned[0].place_id, await flagOn("bids")));
  // Everyone else lands on Places: its search is where you claim (MESITA-3141).
  redirect(PLACES);
}
