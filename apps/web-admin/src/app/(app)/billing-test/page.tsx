import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { getApifyUsage } from "./actions";
import { ApifyUsagePanel } from "./ApifyUsagePanel";
import { BillingTestClient } from "./BillingTestClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

// Ping — Extra. Probes each paid third-party API on its own so an outage can
// be attributed to a vendor rather than inferred from a degraded pipeline.
// The probes wait for the button: that one button runs every vendor — two of
// them bill a token per run, which is not worth a second button or a split UI.
// Apify's spend and run health (MESITA-2852) loads on open: it only reads
// runs Apify already billed.
export const dynamic = "force-dynamic";

export default async function BillingTestPage() {
  const apify = await getApifyUsage(30);
  return (
    <ConfigPageLayout
      title="Ping"
      description="One card per paid API, probed on its own: is the key set, does the vendor still accept it, and what is left on the balance."
    >
      <div className="flex flex-col gap-6">
        <BillingTestClient />
        <ApifyUsagePanel initial={apify} />
      </div>
      <FaqCard folded items={PAGE_FAQS.ping} />
    </ConfigPageLayout>
  );
}
