import { notFound, redirect } from "next/navigation";
import { readCard } from "@/lib/card-read";
import { isPlaceId } from "@/lib/place-id";
import { createServerSupabase } from "@/lib/supabase/server";
import { PayPage } from "./PayPage";

export const dynamic = "force-dynamic";

// Pay a bill at this one place. It is for a guest who holds the place's card,
// who gave their name and age to get it; anyone else goes to the card.
export default async function Page({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  if (!isPlaceId(placeId)) notFound();
  const { read, signedIn } = await readCard(await createServerSupabase(), placeId);
  if (read.kind === "failed") throw new Error("the card did not answer");
  if (!signedIn || read.kind !== "card" || !read.card.member) redirect(`/${placeId}`);
  return <PayPage placeId={placeId} placeName={read.card.place.name} />;
}
