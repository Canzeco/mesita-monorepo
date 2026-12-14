import { ConfigPageLayout } from "@/components/admin-ui";
import { getEditionConfig } from "./actions";
import { DEFAULT_CONFIG, DEFAULT_LIMITS } from "./catalog";
import { EditionClient } from "./EditionClient";

// Edition (MESITA-6908): the rules for what a person changes by hand. Safety
// checks on uploaded photos and typed text, the kinds they refuse, the limits.
export const dynamic = "force-dynamic";

export default async function EditionConfigPage() {
  const res = await getEditionConfig();
  return (
    <ConfigPageLayout
      title="Edition"
      description="The rules for what a person changes by hand."
    >
      <EditionClient
        initialConfig={res.ok ? res.config : DEFAULT_CONFIG}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
        initialLimits={res.ok ? res.limits : DEFAULT_LIMITS}
        initialCategories={res.ok ? res.categories : []}
      />
    </ConfigPageLayout>
  );
}
