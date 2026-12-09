import { PlaceColumn } from "@/components/guest/place/PlaceColumn";
import { readPlaceOnce, safeDecode } from "@/lib/load-place";

export const dynamic = "force-dynamic";

// A PLACE'S ADDRESS OPENED DIRECTLY (MESITA-6437): from lg the shell shows
// three columns, the feed in the centre and the place here. The page under
// place/[id] reads the same place (one read per request) and owns the
// redirects and the counts, so this twin only draws it, and only from lg.
export default async function PlaceSlotDirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const place = await readPlaceOnce(id).catch(() => null);
  if (!place) return null;
  return (
    <div className="hidden h-full min-h-0 flex-1 flex-col lg:flex">
      <PlaceColumn place={place} placeRef={safeDecode(id).trim()} track={false} />
    </div>
  );
}
