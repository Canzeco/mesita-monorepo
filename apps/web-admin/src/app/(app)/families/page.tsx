import { ConfigPageLayout, FaqCard } from "@/components/admin-ui";
import { getEditionConfig } from "../edition-config/actions";
import { DEFAULT_CONFIG, DEFAULT_LIMITS } from "../edition-config/catalog";
import { EDITION_FAQS } from "../edition-config/faqs";
import { getEnrichSettings } from "../enricher-config/actions";
import { CREATION_FAQS, UPDATION_FAQS } from "../enricher-config/faqs";
import { crenupSettingsFrom, SETTINGS_FALLBACK } from "../enricher-config/seed";
import { getFamiliesMap } from "./actions";
import { CATEGORIES_FAQS } from "./faqs";
import { JumpRow } from "./JumpRow";
import { PLACE_SETTINGS_TITLE } from "./nav";
import { PlacesSettingsClient } from "./PlacesSettingsClient";

export const dynamic = "force-dynamic";

/** The newest of the stamps the three reads saw: they read one row. */
function newest(stamps: (string | null)[]): string | null {
  const seen = stamps.filter((s): s is string => !!s && !Number.isNaN(Date.parse(s)));
  return seen.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
}

// Settings › Places (MESITA-7366): Categories, Creation, Updation and Edition
// on one page. Three reads, seeded here; a read that fails shows why in its
// own section and leaves the others working.
export default async function PlacesSettingsPage() {
  const [map, settings, edition] = await Promise.all([getFamiliesMap(), getEnrichSettings(), getEditionConfig()]);
  return (
    <ConfigPageLayout
      title={PLACE_SETTINGS_TITLE}
      description="How a place is filed, built, refreshed and edited by hand. One Save for the whole page."
      subnav={<JumpRow />}
    >
      <PlacesSettingsClient
        map={map.ok ? map : null}
        mapError={map.ok ? null : map.error}
        limits={map.ok ? map.limits : null}
        settings={settings.ok ? crenupSettingsFrom(settings.data) : SETTINGS_FALLBACK}
        settingsError={settings.ok ? null : settings.error}
        // Read-only, straight from `_shared/enrich/crenup-prompts.ts`. No fallback: a
        // prompt the console invented would be worse than one it cannot show.
        prompts={settings.ok ? (settings.data.crenupPromptsMeta ?? []) : []}
        models={settings.ok ? (settings.data.modelsMeta ?? []) : []}
        edition={edition.ok ? edition.config : DEFAULT_CONFIG}
        editionLimits={edition.ok ? edition.limits : DEFAULT_LIMITS}
        editionError={edition.ok ? null : edition.error}
        updatedAt={newest([
          map.ok ? map.updatedAt : null,
          settings.ok ? settings.data.updatedAt : null,
          edition.ok ? edition.updatedAt : null,
        ])}
        faqs={<FaqCard items={[...CATEGORIES_FAQS, ...CREATION_FAQS, ...UPDATION_FAQS, ...EDITION_FAQS]} />}
      />
    </ConfigPageLayout>
  );
}
