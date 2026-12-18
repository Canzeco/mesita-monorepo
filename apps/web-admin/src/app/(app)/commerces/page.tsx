import { FaqCard, Chip, ConfigPageLayout } from "@/components/admin-ui";
import { listCommerces } from "./actions";
import { CommercesClient } from "./CommercesClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function CommercesPage() {
  const res = await listCommerces();
  return (
    <ConfigPageLayout
      title="Commerces"
      description="Every Commerce account: what lets a place sell credit."
      right={res.ok && res.testMode ? <Chip tone="warning">Stripe test mode</Chip> : undefined}
    >
      <CommercesClient commerces={res.ok ? res.commerces : []} loadError={res.ok ? null : `Couldn't load the Commerce accounts: ${res.error}`} />
      <FaqCard folded items={PAGE_FAQS.commerces} />
    </ConfigPageLayout>
  );
}
