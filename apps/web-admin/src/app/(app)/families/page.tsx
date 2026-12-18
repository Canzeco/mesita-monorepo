import { ConfigPageLayout, FaqCard, Notice, PageTabs } from "@/components/admin-ui";
import { CATEGORIES_FAQS } from "./faqs";
import { getFamiliesMap } from "./actions";
import { PLACE_SETTINGS_TABS, PLACE_SETTINGS_TITLE } from "./nav";
import { FamiliesExplorer } from "./FamiliesExplorer";
import { FieldLimitsCard } from "./FieldLimitsCard";

export const dynamic = "force-dynamic";

export default async function FamiliesPage() {
  const map = await getFamiliesMap();
  return (
    <ConfigPageLayout
      title={PLACE_SETTINGS_TITLE}
      subnav={<PageTabs label="Place settings" tabs={PLACE_SETTINGS_TABS} current="/families" />}
      description="The Mesita Families, the Google categories Mesita allows, and the Mesita Tags. A place's families are inferred by the Description step, within the Limits below, or set by hand in the Business app. Places are not listed."
    >
      {map.ok ? (
        <div className="flex flex-col gap-6">
          {map.limits ? (
            <FieldLimitsCard limits={map.limits} updatedAt={map.updatedAt} />
          ) : (
            // Never hidden in silence (MESITA-6000): the Limits card needs
            // the limits admin-families-get returns.
            <Notice tone="error">The Limits could not be read, so their card is not shown. Reload to try again.</Notice>
          )}
          <FamiliesExplorer map={map} />
          <FaqCard items={CATEGORIES_FAQS} />
        </div>
      ) : (
        <Notice tone="error">{map.error}</Notice>
      )}
    </ConfigPageLayout>
  );
}
