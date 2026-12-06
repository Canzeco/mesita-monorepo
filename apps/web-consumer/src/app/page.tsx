import type { Metadata, ResolvingMetadata } from "next";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { SignPanel, signPanelMetadata } from "@/components/auth/SignPanel";
import { consumerAuthDestination, safeNextPath } from "@/lib/auth-redirect";

// Root of the consumer subdomain. The proxy sends a signed-out `/` to Home
// and an old link's `/?next=` to /sign (MESITA-4246), so this page renders
// only while ANONYMOUS_BROWSE is off. Then the wall takes /sign too, and `/`
// is where a signed-out guest signs in (the shell's wall and
// /auth/clear-session land here):
//
//   no session              → the Sign panel, the same as /sign (SignPanel:
//                              Apple, Google or phone, MESITA-5404, 6046)
//   session                 → /auth/post-signin (?next= deep link)

export const dynamic = "force-dynamic";

type Params = { searchParams: Promise<{ next?: string; error?: string }> };

// A friend's gift link keeps its card (SignPanel).
export async function generateMetadata(
  { searchParams }: Params,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  return signPanelMetadata(safeNextPath((await searchParams).next), parent);
}

export default async function ConsumerRootPage({ searchParams }: Params) {
  const params = await searchParams;
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) redirect(consumerAuthDestination(params.next));

  // An older failed sign-in sent `/sign?error=oauth`, which the wall (flag
  // off) nested into `next`: show the error from that too, and do not carry
  // the dead address as the guest's destination (MESITA-6232).
  const nested = safeNextPath(params.next);
  const nestedFailure = nested !== null && /^\/sign\?(?:.*&)?error=oauth(?:&|$)/.test(nested);
  const next = nestedFailure ? null : nested;

  return (
    <SignPanel
      supabase={supabase}
      next={next}
      oauthFailed={params.error === "oauth" || nestedFailure}
    />
  );
}
