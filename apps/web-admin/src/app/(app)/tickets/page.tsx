import { FaqCard, ConfigPageLayout, Notice, PageTabs } from "@/components/admin-ui";
import { getBillOfferStats, getVoucherSales, getVoucherTicket } from "../payments/actions";
import { getPricing } from "../payments/pricing-actions";
import { getPayouts } from "../payouts/actions";
import { PayoutsClient } from "../payouts/PayoutsClient";
import { AddsPerWeekCard } from "./AddsPerWeekCard";
import { BillOfferStatsCard } from "./BillOfferStatsCard";
import { getPricingFunnel } from "./funnel";
import { FunnelCard } from "./FunnelCard";
import { listMoneyIssues } from "./money-issues-actions";
import { MoneyIssuesCard } from "./MoneyIssuesCard";
import { VoucherDisputeAlertCard } from "./VoucherDisputeAlertCard";
import { VoucherSalesCard } from "./VoucherSalesCard";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";
// Refunds pays several rows in one press, several calls to Stripe each.
export const maxDuration = 300;

// TICKETS (MESITA-7364, Pato, 2026-12-18): the money that moved, in two tabs
// that were tabs of Logs for a day (MESITA-7316). Sales is voucher sales,
// money issues, the Pay Bill offer, adds and the funnels; Refunds pays the
// guests of a place whose Commerce account ended. Each tab reads only its own
// data. `/money-issues`, `/payouts/refunds` and the old `/logs?tab=` links
// redirect here (next.config.ts).
const TABS = [
  { href: "/tickets", label: "Sales" },
  { href: "/tickets?tab=refunds", label: "Refunds" },
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ tab?: string; ticket?: string }> }) {
  const { tab, ticket } = await searchParams;
  const refunds = tab === "refunds";
  return (
    <ConfigPageLayout
      title="Tickets"
      description="What guests paid, what went wrong with it, and what was paid back."
      subnav={<PageTabs label="Tickets" tabs={TABS} current={TABS[refunds ? 1 : 0].href} />}
    >
      {refunds ? <RefundsTab /> : <SalesTab ticketParam={ticket} />}
      <FaqCard folded items={PAGE_FAQS.tickets} />
    </ConfigPageLayout>
  );
}

async function SalesTab({ ticketParam }: { ticketParam?: string }) {
  // MESITA-5603: `?ticket=` opens one voucher purchase's ticket in the sales card.
  const ticketId = typeof ticketParam === "string" && UUID.test(ticketParam) ? ticketParam : null;
  const [sales, stats, issues, pricing, funnel, ticket] = await Promise.all([
    getVoucherSales(),
    getBillOfferStats(),
    listMoneyIssues(),
    getPricing(),
    getPricingFunnel(),
    ticketId ? getVoucherTicket(ticketId) : null,
  ]);
  return (
    <div className="flex flex-col gap-6">
      {/* MESITA-5138: the chargeback alert, first; hidden when there is none. */}
      {sales.ok ? <VoucherDisputeAlertCard disputes={sales.disputes} /> : <Notice>Couldn&apos;t load voucher disputes: {sales.error}</Notice>}
      {sales.ok ? (
        <VoucherSalesCard capped={sales.capped} weeks={sales.weeks} windowWeeks={sales.window_weeks} purchases={sales.purchases} ticket={ticket} />
      ) : (
        <Notice>Couldn&apos;t load voucher sales: {sales.error}</Notice>
      )}
      <BillOfferStatsCard stats={stats} />
      {/* The nightly check, stuck purchases and payments, with Retry settle
          and Mark resolved. `/money-issues` lands on its anchor. */}
      <MoneyIssuesCard initial={issues.ok ? issues : null} loadError={issues.ok ? null : issues.error} />
      {pricing.ok ? <AddsPerWeekCard funnel={pricing.pricing.add_funnel ?? null} /> : null}
      <FunnelCard funnel={funnel.ok ? funnel.funnel : null} error={funnel.ok ? null : funnel.error} />
    </div>
  );
}

/** Refunds (MESITA-7133): pays the guests of a restaurant whose Commerce
 *  account ended, from what that restaurant paid Mesita. */
async function RefundsTab() {
  const res = await getPayouts("refunds");
  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground text-sm">Credit locked when a restaurant&apos;s Commerce account ended, paid to each guest&apos;s bank account.</p>
      <PayoutsClient page="refunds" initial={res.ok ? res.data : null} loadError={res.ok ? null : res.error} />
    </div>
  );
}
