import { getEnricherModelSettings, getModelsConfig } from "./actions";
import { FaqCard } from "@/components/admin-ui";
import { MODELS_FAQS } from "./faqs";
import { ModelsConfigClient } from "./ModelsConfigClient";
import { loadedStamp } from "./types";

// Server-only load (MESITA-2126): the route is dynamic, so client navigation
// re-renders it with fresh values and the client needs no re-fetch of its own.
// A failed half passes null, and the client shows "unavailable" rather than a
// default dressed as the live value.
export const dynamic = "force-dynamic";

export default async function ModelsConfigPage() {
  const [models, enricher] = await Promise.all([
    getModelsConfig(),
    getEnricherModelSettings(),
  ]);
  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <ModelsConfigClient
        initialConfig={models.ok ? models.data : null}
        initialEnricher={enricher.ok ? enricher.data : null}
        initialUpdatedAt={models.ok && enricher.ok ? loadedStamp(models.updatedAt, enricher.updatedAt) : null}
        loadError={!models.ok ? models.error : !enricher.ok ? enricher.error : null}
      />
      <FaqCard items={MODELS_FAQS} />
    </div>
  );
}
