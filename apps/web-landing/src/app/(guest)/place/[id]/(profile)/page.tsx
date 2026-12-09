import { HomeScreen } from "@/components/guest/home/HomeScreen";

import { PlacePage } from "@/components/guest/place/PlacePage";
import { loadPlaceOrLeave, safeDecode } from "@/lib/load-place";
import { placeMetadata } from "@/lib/place-metadata";

// A PLACE'S ONE PERMANENT ADDRESS, mesita.ai/place/<slug or id>
// (MESITA-6437), the address the phone's Share sends. Behind GUEST_WEB: with
// the switch off, src/proxy.ts answers this address with the "Open Mesita"
// page before it reaches here.
export const dynamic = "force-dynamic";

export const generateMetadata = placeMetadata;

export default async function PlaceRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const place = await loadPlaceOrLeave(id);
  // From lg the centre is Home's feed (Nearby) and the place sits in the
  // right column (@place/place/[id]); below lg the place is the screen.
  return <PlacePage place={place} placeRef={safeDecode(id).trim()} desktop={<HomeScreen lens="near" />} />;
}
