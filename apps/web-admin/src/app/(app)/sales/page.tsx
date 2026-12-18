import { FaqCard, ConfigPageLayout, Notice } from "@/components/admin-ui";
import { getBillOfferStats, getVoucherSales, getVoucherTicket } from "../payments/actions";
import { getPricing } from "../payments/pricing-actions";
import { AddsPerWeekCard } from "./AddsPerWeekCard";
import { BillOfferStatsCard } from "./BillOfferStatsCard";
import { getPricingFunnel } from "./funnel";
import { FunnelCard } from "./FunnelCard";
import { VoucherSalesCard } from "./VoucherSalesCard";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// SALES (MESITA-7412): the numbers that were Tickets › Sales: vouchers by
// week, the Pay Bill offer, places added per week and the two funnels.
// MESITA-5603: `?ticket=` opens one voucher purchase's ticket, with Stripe's
// fee and Mesita's net; Tickets › Vouchers links each row to it.
export default async function SalesPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const { ticket: param } = await searchParams;
  const ticketId = typeof param === "string" && UUID.test(param) ? param : null;
  const [sales, stats, pricing, funnel, ticket] = await Promise.all([
    getVoucherSales(),
    getBillOfferStats(),
    getPricing(),
    getPricingFunnel(),
    ticketId ? getVoucherTicket(ticketId) : null,
  ]);
  return (
    <ConfigPageLayout title="Sales" description="What sold each week, and how places get added.">
      {sales.ok ? (
        <VoucherSalesCard capped={sales.capped} weeks={sales.weeks} windowWeeks={sales.window_weeks} purchases={sales.purchases} ticket={ticket} />
      ) : (
        <Notice>Couldn&apos;t load voucher sales: {sales.error}</Notice>
      )}
      <BillOfferStatsCard stats={stats} />
      {pricing.ok ? <AddsPerWeekCard funnel={pricing.pricing.add_funnel ?? null} /> : null}
      <FunnelCard funnel={funnel.ok ? funnel.funnel : null} error={funnel.ok ? null : funnel.error} />
      <FaqCard folded items={PAGE_FAQS.sales} />
    </ConfigPageLayout>
  );
}
