import { ConfigPageLayout, FaqCard } from "@/components/admin-ui";
import { DISCOVERY_FAQS } from "./faqs";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { getDiscoveryConfig } from "./actions";
import { JumpRow } from "./JumpRow";
import { TimingWeightsBox } from "./TimingWeightsBox";
import { DEFAULT_CONFIG, type DiscoveryConfig } from "./catalog";
import { ConfigLastSaved, DiscoverySaveScope } from "./PipelineBoxes";
import { ScoreOverlayBox } from "./ScoreOverlayBox";
import { LanesBox } from "./LanesBox";
import { FeedsBox } from "./FeedsBox";
import { MapDisplayBox } from "./MapDisplayBox";
import { SearchbarsBox } from "./SearchbarsBox";
import { SocialDiscoveryBox } from "./SocialDiscoveryBox";

// Discovery: ONE page, no subpages (MESITA-2327). Numbers first since
// MESITA-4694 (Pato: "make it cleaner … simpler"): a pinned jump row, the
// page's "Config last saved" line, then seven cards in this order: Score
// overlay, Lanes, Timing periods (read only, MESITA-5421), Feeds, Map, Search
// bars, Social (the last card, MESITA-5693), and after them the FAQs.
// Consumer Deep (Soon) and Premier Prices left the page (MESITA-3828); their
// stored settings stay on the config blob.
export default async function DiscoveryPage() {
  const loaded = await getDiscoveryConfig();
  const seed: ConfigSeed<DiscoveryConfig> = {
    initialConfig: loaded.ok ? loaded.config : DEFAULT_CONFIG,
    initialUpdatedAt: loaded.ok ? loaded.updatedAt : null,
    loadError: loaded.ok ? null : loaded.error,
  };
  return (
    <ConfigPageLayout
      title="Discovery"
      description="How Mesita finds and ranks places. Each section saves on its own."
    >
      <JumpRow />
      <DiscoverySaveScope initialUpdatedAt={seed.initialUpdatedAt}>
        <div className="flex flex-col gap-6">
          <ConfigLastSaved />
          <ScoreOverlayBox {...seed} />
          <LanesBox {...seed} />
          <TimingWeightsBox />
          <FeedsBox {...seed} />
          <MapDisplayBox {...seed} />
          <SearchbarsBox {...seed} />
          <SocialDiscoveryBox {...seed} />
          <FaqCard items={DISCOVERY_FAQS} />
        </div>
      </DiscoverySaveScope>
    </ConfigPageLayout>
  );
}
