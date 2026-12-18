import Link from "next/link";
import { ConfigPageLayout, Notice } from "@/components/admin-ui";
import { JUMP_BAR_CLASS } from "@/components/admin-ui/classes";
import { cn } from "@/components/admin-ui/cn";
import { getActivitySummary } from "@/lib/activity-summary";
import { getReservationsConfig } from "../reservations-config/actions";
import { getBillOfferStats, getVoucherSales, getVoucherTicket } from "../payments/actions";
import { getPricing } from "../payments/pricing-actions";
import { getPayouts } from "../payouts/actions";
import { PayoutsClient } from "../payouts/PayoutsClient";
import { listGoogleIds, listLogs } from "./actions";
import { AddsPerWeekCard } from "./AddsPerWeekCard";
import { BillOfferStatsCard } from "./BillOfferStatsCard";
import { getPricingFunnel } from "./funnel";
import { FunnelCard } from "./FunnelCard";
import { GoogleIdsCard } from "./GoogleIdsCard";
import { LogsClient } from "./LogsClient";
import { listMoneyIssues } from "./money-issues-actions";
import { MoneyIssuesCard } from "./MoneyIssuesCard";
import { NeedsAttentionCard } from "./NeedsAttentionCard";
import { VoucherDisputeAlertCard } from "./VoucherDisputeAlertCard";
import { VoucherSalesCard } from "./VoucherSalesCard";

export const dynamic = "force-dynamic";
// Refunds pays several rows in one press, several calls to Stripe each.
export const maxDuration = 300;

// LOGS (MESITA-7316, Pato, 2026-12-17: sales and refunds "in logs"): what
// happened, in three tabs. Activity is the feed; Sales is what the Payments
// page used to show under its settings (voucher sales, money issues, the
// Pay Bill offer, adds and the funnels); Refunds is the old Payouts ›
// Refunds page. Each tab reads only its own data. `?tab=` picks one;
// `/money-issues` and `/payouts/refunds` redirect here (next.config.ts).
const TABS = [
  ["activity", "Activity"],
  ["sales", "Sales"],
  ["refunds", "Refunds"],
] as const;
type Tab = (typeof TABS)[number][0];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ tab?: string; ticket?: string }> }) {
  const { tab: tabParam, ticket } = await searchParams;
  const tab: Tab = tabParam === "sales" || tabParam === "refunds" ? tabParam : "activity";
  return (
    <ConfigPageLayout
      title="Logs"
      description="What happened: the activity feed, sales and money issues, and refunds."
      subnav={
        <nav aria-label="Logs" className={`${JUMP_BAR_CLASS} z-20 flex flex-wrap gap-2`}>
          {TABS.map(([id, label]) => (
            <Link
              key={id}
              href={id === "activity" ? "/logs" : `/logs?tab=${id}`}
              aria-current={tab === id ? "page" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-semibold transition",
                tab === id ? "bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground border",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      }
    >
      {tab === "sales" ? <SalesTab ticketParam={ticket} /> : tab === "refunds" ? <RefundsTab /> : <ActivityTab />}
    </ConfigPageLayout>
  );
}

async function ActivityTab() {
  // Reservations that need a human (MESITA-4293: logs live here, never on a
  // settings page). A failed read is shown, not hidden (MESITA-4142).
  const [initialLogs, initialSummary, reservations, googleIds] = await Promise.all([
    listLogs(),
    getActivitySummary(),
    getReservationsConfig(),
    listGoogleIds(),
  ]);
  return (
    <>
      <NeedsAttentionCard
        rows={reservations.ok ? reservations.needsAttention : []}
        error={reservations.ok ? reservations.needsAttentionError : reservations.error}
        more={reservations.ok ? reservations.needsAttentionMore : false}
        cap={reservations.ok ? reservations.needsAttentionCap : null}
      />
      <GoogleIdsCard result={googleIds} />
      <LogsClient initialLogs={initialLogs} initialSummary={initialSummary} />
    </>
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
