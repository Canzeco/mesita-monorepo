import { ConfigPageLayout } from "@/components/admin-ui";
import { getCapabilities } from "./actions";
import { CapabilitiesClient } from "./CapabilitiesClient";
import { DEFAULT_CAPABILITIES } from "./catalog";
import { CAPABILITIES_FAQS } from "./faqs";

// Capabilities (Pato, 2026-12-22, MESITA-7700): five switches, each hiding a
// whole product everywhere. "They are hidden, not deleted."
export const dynamic = "force-dynamic";

export default async function CapabilitiesPage() {
  const res = await getCapabilities();
  return (
    <ConfigPageLayout save title="Capabilities" faqs={CAPABILITIES_FAQS} description="The products Mesita offers.">
      <CapabilitiesClient
        initialConfig={res.ok ? res.config : DEFAULT_CAPABILITIES}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
      />
    </ConfigPageLayout>
  );
}
