import { ConfigPageLayout, Notice } from "@/components/admin-ui";
import { getBillOfferStats, getVoucherSales } from "../payments/actions";
import { getPricing } from "../payments/pricing-actions";
import { AddsPerWeekCard } from "./AddsPerWeekCard";
import { BillOfferStatsCard } from "./BillOfferStatsCard";
import { getPricingFunnel } from "./funnel";
import { FunnelCard } from "./FunnelCard";
import { VoucherSalesCard } from "./VoucherSalesCard";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

// TRENDS (MESITA-7452): the weekly numbers that were Sales: vouchers by week,
// the Pay Bill offer, places added per week and the two funnels. Sales is now
// Stripe's own entries.
export default async function TrendsPage() {
  const [sales, stats, pricing, funnel] = await Promise.all([getVoucherSales(), getBillOfferStats(), getPricing(), getPricingFunnel()]);
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.trends} title="Trends" description="What sold each week, and how places get added.">
      {sales.ok ? (
        <VoucherSalesCard capped={sales.capped} weeks={sales.weeks} windowWeeks={sales.window_weeks} purchases={sales.purchases} />
      ) : (
        <Notice>Couldn&apos;t load voucher sales: {sales.error}</Notice>
      )}
      <BillOfferStatsCard stats={stats} />
      {pricing.ok ? <AddsPerWeekCard funnel={pricing.pricing.add_funnel ?? null} /> : null}
      <FunnelCard funnel={funnel.ok ? funnel.funnel : null} error={funnel.ok ? null : funnel.error} />
    </ConfigPageLayout>
  );
}
