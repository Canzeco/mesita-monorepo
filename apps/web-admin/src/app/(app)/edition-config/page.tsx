import { ConfigPageLayout } from "@/components/admin-ui";
import { getEditionConfig } from "./actions";
import { DEFAULT_CONFIG, DEFAULT_LIMITS, NO_REFUSALS } from "./catalog";
import { EditionClient } from "./EditionClient";

// Edition (MESITA-6908): the rules for what a person changes by hand. Safety
// checks on uploaded photos and typed text, the kinds they refuse, the photo
// limits, then what the checks refused.
export const dynamic = "force-dynamic";

export default async function EditionConfigPage() {
  const res = await getEditionConfig();
  return (
    <ConfigPageLayout
      title="Edition"
      description="The rules for what a person changes by hand: a place's photos and profile from Business, and a guest's own profile. Nothing here touches Create or Updation."
    >
      <EditionClient
        initialConfig={res.ok ? res.config : DEFAULT_CONFIG}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
        initialLimits={res.ok ? res.limits : DEFAULT_LIMITS}
        initialCategories={res.ok ? res.categories : []}
        initialRefusals={res.ok ? res.refusals : NO_REFUSALS}
      />
    </ConfigPageLayout>
  );
}
