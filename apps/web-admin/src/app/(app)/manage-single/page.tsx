import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { getEnrichSettings } from "../enricher-config/actions";
import { getDiscoveryConfig } from "../filters-config/actions";
import { DEFAULT_NAME_ADMIN } from "../filters-config/catalog";
import { SinglePlaceClient } from "./SinglePlaceClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// Objects › Single Place — the picker. One box finds a place by Google Place
// ID or by name; a hit opens the place in the Business app (MESITA-3104), which
// is the Single Place editor rendered here (MESITA-2086). An ID
// Mesita does not hold yet gets Create, and then opens the same way. With
// Creation › "Create the profile on open · admin app" on, a Google-only
// row's name creates and opens it too (MESITA-2298); the EF re-checks the
// switch, so this seed only decides the affordance.
//
// The header lives on this page, not a layout: the place beneath
// the place page draws its own heading there.
export const dynamic = "force-dynamic";

// Find's empty search is ONE server action that walks the whole catalogue
// batch by batch (listAllPlaces); a big catalogue must not hit the default
// timeout. A batch that fails still keeps the ones that loaded.
export const maxDuration = 300;

export default async function ManageSinglePlacePage() {
  const [settings, discovery] = await Promise.all([
    getEnrichSettings(),
    getDiscoveryConfig(),
  ]);
  // Discovery › Word by Admin (MESITA-2322); a failed read keeps Find's
  // defaults, which are its behaviour before the knobs existed.
  const find = discovery.ok ? discovery.config.name.admin : DEFAULT_NAME_ADMIN;
  const createOnOpen = settings.ok
    ? settings.data.enrichCreateOnOpenAdmin !== false
    : true;
  return (
    <ConfigPageLayout
        title="Single Place"
        description="Find one place by name or Google Place ID, then open it."
    >
      <div className="pb-6 sm:pb-10">
        <SinglePlaceClient createOnOpen={createOnOpen} find={find} />
      </div>
      <FaqCard folded items={PAGE_FAQS.single} />
    </ConfigPageLayout>
  );
}
