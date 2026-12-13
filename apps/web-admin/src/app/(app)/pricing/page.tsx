import { Notice, PageContainer, PageHeader } from "@/components/admin-ui";
import { getPricing } from "./actions";
import { PricingClient } from "./PricingClient";
import { AddsPerWeekCard } from "./AddsPerWeekCard";
import { PremierOpsCard } from "./PremierOpsCard";
import { FunnelCard } from "./FunnelCard";
import { getPricingFunnel } from "./funnel";

// ADMIN › PRICING (MESITA-6354, Pato, 2026-12-08: "one page where Pato sets
// every price on the platform by hand"). Seven boxes: the three vouchers
// (price per currency, bonus percent), Mesita's voucher fee (0 %, locked; 10 % on bids, MESITA-6645), the price
// to add a place, Premier (one plan, a year, MESITA-6696; Max retired,
// MESITA-6818), and the credit line sizes. Every number comes from admin-pricing-get; a save goes through
// admin-pricing-save and is the price at the next read everywhere: the
// guest's Offers screen, the Business console, the add-a-place checkout and
// the Premier shop. Under them, Places added per week (MESITA-6390): the
// add funnel counted from its raw events on each load. Then Add and upgrade
// funnels (MESITA-6474): both funnels by flow over 30 days, the upgrades
// waiting at the claim and the failed webhook events, from
// admin-pricing-funnel. Last, Premier subscriptions (MESITA-6465): resync,
// release and override through admin-premier-ops, each audited.
export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const [res, funnel] = await Promise.all([getPricing(), getPricingFunnel()]);
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Pricing"
        description="Every price on Mesita, set by hand. A save is the price everywhere at the next read; a purchase already started keeps its own."
      />
      {res.ok ? (
        <>
          <PricingClient initial={res.pricing} />
          <AddsPerWeekCard funnel={res.pricing.add_funnel ?? null} />
          <FunnelCard funnel={funnel.ok ? funnel.funnel : null} error={funnel.ok ? null : funnel.error} />
          <PremierOpsCard />
        </>
      ) : (
        <Notice>Couldn&apos;t load the prices: {res.error}</Notice>
      )}
    </PageContainer>
  );
}
