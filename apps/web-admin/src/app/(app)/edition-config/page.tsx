import { ConfigPageLayout, PageTabs } from "@/components/admin-ui";
import { PLACE_SETTINGS_TABS, PLACE_SETTINGS_TITLE } from "../families/nav";
import { getEditionConfig } from "./actions";
import { EDITION_PARENT } from "./nav";
import { DEFAULT_CONFIG, DEFAULT_LIMITS } from "./catalog";
import { EditionClient } from "./EditionClient";

// Edition (MESITA-6908): the rules for what a person changes by hand. Safety
// checks on uploaded photos and typed text, and the limits.
export const dynamic = "force-dynamic";

export default async function EditionConfigPage() {
  const res = await getEditionConfig();
  return (
    <ConfigPageLayout
      title={PLACE_SETTINGS_TITLE}
      subnav={<PageTabs label="Place settings" tabs={PLACE_SETTINGS_TABS} current={EDITION_PARENT.href} />}
      description="The rules for what a person changes by hand."
    >
      <EditionClient
        initialConfig={res.ok ? res.config : DEFAULT_CONFIG}
        initialUpdatedAt={res.ok ? res.updatedAt : null}
        loadError={res.ok ? null : res.error}
        initialLimits={res.ok ? res.limits : DEFAULT_LIMITS}
      />
    </ConfigPageLayout>
  );
}
