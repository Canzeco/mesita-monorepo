import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { listAllPlaces } from "../manage-multiple/actions";
import { PlacesClient } from "./PlacesClient";

export const dynamic = "force-dynamic";

// The read walks the whole catalogue batch by batch; a big one must not hit
// the default timeout.
export const maxDuration = 300;

export default async function PlacesPage() {
  const res = await listAllPlaces();
  return (
    <ConfigPageLayout title="Places" description="Every place on Mesita. A name opens it in Mesita Business.">
      <PlacesClient places={res.ok ? res.data.places : []} loadError={res.ok ? null : `Couldn't load the places: ${res.error}`} />
      <FaqCard folded items={PAGE_FAQS.single} />
    </ConfigPageLayout>
  );
}
