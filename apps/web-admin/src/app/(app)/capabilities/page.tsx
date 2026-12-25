import { ConfigPageLayout } from "@/components/admin-ui";
import { getCapabilities, listPlaceChoices } from "./actions";
import { CapabilitiesClient } from "./CapabilitiesClient";
import { DEFAULT_CAPABILITIES } from "./catalog";
import { CAPABILITIES_FAQS } from "./faqs";

// Capabilities (Pato, 2026-12-22, MESITA-7700): five switches, each hiding a
// whole product everywhere. "They are hidden, not deleted."
export const dynamic = "force-dynamic";
// The Rewards test places pick from every place on Mesita, read in batches
// while the page is already on screen (MESITA-7740), as Objects › Places does.
export const maxDuration = 300;

export default async function CapabilitiesPage() {
  // Not awaited: the switches draw at once and the places stream in.
  const places = listPlaceChoices();
  const res = await getCapabilities();
  return (
    <ConfigPageLayout save title="Capabilities" faqs={CAPABILITIES_FAQS} description="The products Mesita offers.">
      <CapabilitiesClient
        initialConfig={res.ok ? res.config : DEFAULT_CAPABILITIES}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
        places={places}
      />
    </ConfigPageLayout>
  );
}
