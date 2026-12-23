import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { readCard } from "@/lib/card-read";
import { googleFirstName } from "@/lib/details";
import { isEmbedded } from "@/lib/embedded";
import { isMissing } from "@/lib/enter";
import { isPlaceId } from "@/lib/place-id";
import { createServerSupabase } from "@/lib/supabase/server";
import { CardPage, isNote } from "./CardPage";

export const dynamic = "force-dynamic";

// rewards.mesita.ai/<place id>, what the place's printed QR opens. A guest with
// a session lands on their card; anyone else sees the card they can get. The
// address may ask for a form or a sentence, never for a card.
export default async function Page({ params, searchParams }: { params: Promise<{ placeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { placeId } = await params;
  if (!isPlaceId(placeId)) notFound();
  const q = await searchParams;
  const supabase = await createServerSupabase();
  const [answer, { data }] = await Promise.all([readCard(supabase, placeId), supabase.auth.getClaims()]);
  const claims = answer.signedIn ? data?.claims : null;
  const providers = (claims?.app_metadata as { providers?: unknown } | undefined)?.providers;
  return (
    <CardPage
      placeId={placeId}
      first={answer}
      ask={typeof q.ask === "string" ? q.ask.split(".").filter(isMissing) : []}
      note={isNote(q.note) ? q.note : null}
      refId={typeof q.ref === "string" && /^[0-9a-f]{8}$/.test(q.ref) ? q.ref : null}
      googleName={googleFirstName(claims?.user_metadata)}
      phoneOnly={Array.isArray(providers) && providers.includes("phone") && !providers.includes("google")}
      embedded={isEmbedded((await headers()).get("user-agent"))}
    />
  );
}
