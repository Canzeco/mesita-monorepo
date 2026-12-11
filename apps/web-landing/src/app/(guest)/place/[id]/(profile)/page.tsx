
import { PlacePage } from "@/components/guest/place/PlacePage";
import { DiscoverScreen } from "@/components/guest/search/DiscoverScreen";
import {
  loadPlaceOrLeave,
  placeCanonicalRef,
  readPlaceRecordOnce,
  safeDecode,
} from "@/lib/load-place";
import { jsonLdScript, placeJsonLd } from "@/lib/place-jsonld";
import { placeMetadata } from "@/lib/place-metadata";

// A PLACE'S ONE PERMANENT ADDRESS, mesita.ai/place/<slug or id>
// (MESITA-6437), the address the phone's Share sends. Behind GUEST_WEB: with
// the switch off, src/proxy.ts answers this address with the "Open Mesita"
// page before it reaches here.
export const dynamic = "force-dynamic";

export const generateMetadata = placeMetadata;

export default async function PlaceRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  // The id form, or any spelling that is not the slug, is a permanent
  // redirect to /place/<slug>, its query kept (MESITA-6441).
  const place = await loadPlaceOrLeave(id, {
    canonical: { query: await searchParams },
  });
  // The place's structured data (lib/place-jsonld.ts): what Mesita holds,
  // never Google's rating. Same cached read as above.
  const record = await readPlaceRecordOnce(id);
  const ld = record
    ? jsonLdScript(
        placeJsonLd(
          record.row,
          place,
          `/place/${encodeURIComponent(placeCanonicalRef(id, record.row))}`,
        ),
      )
    : null;
  // From md the place is the centred modal over Discover's map, as when it
  // opens from the map (MESITA-6741: it drew the old Home grid); below md
  // the place is the screen.
  return (
    <>
      {ld ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ld }}
        />
      ) : null}
      <PlacePage
        place={place}
        placeRef={safeDecode(id).trim()}
        desktop={<DiscoverScreen />}
      />
    </>
  );
}
