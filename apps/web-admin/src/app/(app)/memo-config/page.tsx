import { ConfigPageLayout, FaqCard } from "@/components/admin-ui";
import type { ConfigSeed } from "@/components/admin-ui/use-config-editor";
import { getDiscoveryConfig } from "../filters-config/actions";
import { DEFAULT_CONFIG, type DiscoveryConfig } from "../filters-config/catalog";
import { ConfigLastSaved, DiscoverySaveScope } from "../filters-config/PipelineBoxes";
import { MemoSearchBox, MemoVoiceBox } from "./MemoBoxes";
import { MEMO_FAQS } from "./faqs";

// Configurations › Memo (MESITA-7173, Pato: "in configurations add a page for
// memo"). Memo's settings live on the discovery config (`chat.prompt`,
// `deep`), so its cards save through Discovery's one write path and stamp.
// The model is Models' and the daily limits are Limits': the FAQs link there.
export const dynamic = "force-dynamic";

export default async function MemoConfigPage() {
  const loaded = await getDiscoveryConfig();
  const seed: ConfigSeed<DiscoveryConfig> = {
    initialConfig: loaded.ok ? loaded.config : DEFAULT_CONFIG,
    initialUpdatedAt: loaded.ok ? loaded.updatedAt : null,
    loadError: loaded.ok ? null : loaded.error,
  };
  return (
    <ConfigPageLayout
      title="Memo"
      description="The AI agent guests chat with, in the app and on mesita.ai. Each section saves on its own."
    >
      <DiscoverySaveScope initialUpdatedAt={seed.initialUpdatedAt}>
        <div className="flex flex-col gap-6">
          <ConfigLastSaved />
          <MemoVoiceBox {...seed} defaultVoice={loaded.ok ? loaded.memoDefaultVoice : null} />
          <MemoSearchBox {...seed} />
          <FaqCard items={MEMO_FAQS} />
        </div>
      </DiscoverySaveScope>
    </ConfigPageLayout>
  );
}
