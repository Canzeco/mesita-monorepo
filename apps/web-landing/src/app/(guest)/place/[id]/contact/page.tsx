import { PlaceContactPage } from "@/components/guest/place/PlaceContactSheet";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeTitleMetadata } from "@/lib/place-metadata";

export const dynamic = "force-dynamic";

// The tab names the place (MESITA-6456).
export const generateMetadata = placeTitleMetadata;

// Contact (MESITA-4111; on the web since MESITA-6437): a page under the
// place. The rows are the place's own links.
export default async function PlaceContactRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const place = await loadPlaceOrLeave(id);
  return <PlaceContactPage place={place} placeRef={safeDecode(id).trim()} />;
}
