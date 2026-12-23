import { Chip, ConfigPageLayout } from "@/components/admin-ui";
import { listStripes } from "./actions";
import { StripesClient } from "./StripesClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function StripesPage() {
  const res = await listStripes();
  return (
    <ConfigPageLayout
      faqs={PAGE_FAQS.stripes}
      title="Stripes"
      description="Every place's Stripe account: where its money arrives."
      right={res.ok && res.testMode ? <Chip tone="warning">Stripe test mode</Chip> : undefined}
    >
      <StripesClient stripes={res.ok ? res.stripes : []} loadError={res.ok ? null : `Couldn't load the Stripe accounts: ${res.error}`} />
    </ConfigPageLayout>
  );
}
