import { ConfigPageLayout, FaqCard } from "@/components/admin-ui";
import { CREATION_FAQS, UPDATION_FAQS } from "./faqs";
import { normalizeTier } from "@/lib/synthesis-quality";
import { getAtlasSettings } from "./actions";
import { CrenupClient } from "./CrenupClient";
import type { CrenupView } from "./SectionStrip";
import { type CrenupSettings } from "./crenup-guards";

// How a place becomes a profile, as two pages (MESITA-2083):
// Creation (Models · Create) and Updation (Fast Update · Deep Update ·
// Deep Enrich · Functions,
// MESITA-3924). Search eligibility is Discovery › Map, not here.
//
// One GET, seeded server-side, for either page. A failed load blocks Save so
// client defaults cannot overwrite the live singleton (MESITA-737).

const SETTINGS_FALLBACK: CrenupSettings = {
  gatherGoogleImages: 10,
  gatherInstagramDepth: 10,
  gatherReviews: 100,
  imageVisionEnabled: true,
  saveImagesToStorage: true,
  saveTotalImages: 10,
  analyzeGoogleImages: 10,
  analyzeInstagramImages: 10,
  imageAnalysisPrompt: "",
  imageSortingPrompt: "",
  synthesisQuality: "efficient",
  visionQuality: "efficient",
  perplexityPreset: "pro-search",
  discoverWebsiteN: 5,
  discoverInstagramN: 5,
  discoverFacebookN: 3,
  discoverOpentableN: 3,
  discoverUbereatsN: 0,
  requestThreshold: 10,
  createOnOpenConsumer: true,
  createOnOpenAdmin: true,
  consumerCreatesPerDay: 1000,
  consumerMinGoogleReviews: 10,
  consumerCreatesPerMonth: 10,
  consumerCreatePaid: true,
  consumerCreatePriceCents: 1000,
  consumerCreateStartsPerIpHour: 10,
  allowAnyGoogleCategory: false,
  updateFirstAfterViews: 10,
  updateEveryViews: 10,
  reviewsUpdateFirstAfterViews: 50,
  updateEnabled: true,
  reviewsUpdateEnabled: true,
  reviewsUpdateEveryViews: 50,
  enrichEveryViews: 300,
};

const TITLE: Record<CrenupView, string> = {
  creation: "Creation",
  uprich: "Updation",
};

// The template's one line under the title (Docs › Design §C, config pages).
const DESCRIPTION: Record<CrenupView, string> = {
  creation: "How a new place becomes a profile, and who may add one.",
  uprich: "When a profile refreshes, and what each refresh fetches.",
};

export async function CrenupPage({ view }: { view: CrenupView }) {
  const settings = await getAtlasSettings();

  return (
    <ConfigPageLayout title={TITLE[view]} description={DESCRIPTION[view]}>
    <CrenupClient
      view={view}
      initialSettings={
        settings.ok
          ? {
              gatherGoogleImages: settings.data.enrichGatherGoogleImages,
              gatherInstagramDepth: settings.data.enrichGatherInstagramDepth,
              gatherReviews: settings.data.enrichGatherReviews,
              imageVisionEnabled: settings.data.enrichImageVisionEnabled,
              saveImagesToStorage: settings.data.enrichSaveImagesToStorage,
              saveTotalImages: settings.data.enrichSaveTotalImages,
              analyzeGoogleImages: settings.data.enrichAnalyzeGoogleImages,
              analyzeInstagramImages:
                settings.data.enrichAnalyzeInstagramImages,
              imageAnalysisPrompt: settings.data.enrichImageAnalysisPrompt,
              imageSortingPrompt: settings.data.enrichImageSortingPrompt,
              synthesisQuality: normalizeTier(settings.data.enrichSynthesisQuality),
              visionQuality: normalizeTier(settings.data.enrichVisionQuality),
              perplexityPreset:
                settings.data.enrichPerplexityPreset ?? "pro-search",
              discoverWebsiteN: settings.data.enrichDiscoverWebsiteN,
              discoverInstagramN: settings.data.enrichDiscoverInstagramN,
              discoverFacebookN: settings.data.enrichDiscoverFacebookN,
              discoverOpentableN: settings.data.enrichDiscoverOpentableN,
              discoverUbereatsN: settings.data.enrichDiscoverUbereatsN,
              requestThreshold: settings.data.enrichRequestThreshold ?? 10,
              createOnOpenConsumer: settings.data.enrichCreateOnOpenConsumer !== false,
              createOnOpenAdmin: settings.data.enrichCreateOnOpenAdmin !== false,
              consumerCreatesPerDay: settings.data.enrichConsumerCreatesPerDay ?? 1000,
              consumerMinGoogleReviews: settings.data.enrichConsumerMinGoogleReviews ?? 10,
              consumerCreatesPerMonth: settings.data.enrichConsumerCreatesPerMonth ?? 10,
              // Code default true (MESITA-5180); the live row is seeded false.
              consumerCreatePaid: settings.data.enrichConsumerCreatePaid !== false,
              consumerCreatePriceCents: settings.data.enrichConsumerCreatePriceCents ?? 1000,
              consumerCreateStartsPerIpHour:
                settings.data.enrichConsumerCreateStartsPerIpHour ?? 10,
              allowAnyGoogleCategory: settings.data.enrichAllowAnyGoogleCategory === true,
              updateFirstAfterViews: settings.data.updateFirstAfterViews ?? 10,
              updateEveryViews: settings.data.updateEveryViews ?? 10,
              reviewsUpdateFirstAfterViews: settings.data.reviewsUpdateFirstAfterViews ?? 50,
              updateEnabled: settings.data.updateEnabled !== false,
              reviewsUpdateEnabled: settings.data.reviewsUpdateEnabled !== false,
              reviewsUpdateEveryViews: settings.data.reviewsUpdateEveryViews ?? 50,
              enrichEveryViews: settings.data.enrichEveryViews ?? 300,
            }
          : SETTINGS_FALLBACK
      }
      settingsUpdatedAt={settings.ok ? settings.data.updatedAt : null}
      settingsLoadError={settings.ok ? null : settings.error}
      // Read-only, straight from `_shared/enrich/crenup-prompts.ts`. No fallback: a
      // prompt the console invented would be worse than one it cannot show.
      prompts={settings.ok ? (settings.data.crenupPromptsMeta ?? []) : []}
    />
    <div className="mt-6">
      <FaqCard items={view === "creation" ? CREATION_FAQS : UPDATION_FAQS} />
    </div>
    </ConfigPageLayout>
  );
}
