import { FaqCard, Notice, PageContainer, PageHeader } from "@/components/admin-ui";
import { getBillOfferStats, getVoucherPrices, getVoucherSales, getVoucherTicket } from "./actions";
import { MoneyConfigCard } from "./MoneyConfigCard";
import { getMoneyConfig } from "./money-config";
import { PreviewOrderCard } from "./PreviewOrderCard";
import { BillOfferStatsCard } from "./BillOfferStatsCard";
import { VoucherSalesCard } from "./VoucherSalesCard";
import { VoucherDisputeAlertCard } from "./VoucherDisputeAlertCard";
import { CheckoutCopyCard } from "./CheckoutCopyCard";
import { getCheckoutCopy } from "./checkout-copy";
import { MoneyIssuesCard } from "./MoneyIssuesCard";
import { listMoneyIssues } from "./money-issues-actions";
import { OFFERS_FAQS } from "./faqs";
import { getPricing } from "./pricing-actions";
import { PricingClient } from "./PricingClient";
import { AddsPerWeekCard } from "./AddsPerWeekCard";
import { PremierOpsCard } from "./PremierOpsCard";
import { FunnelCard } from "./FunnelCard";
import { getPricingFunnel } from "./funnel";

// ADMIN › OFFERS (Pato, 2026-11-14, MESITA-3918: "create a new page in
// Admin called Payments, there create a subsection called Vouchers ... like a
// table for each value"). Every number comes from the server
// (admin-voucher-prices-get); the cards save through
// admin-cashback-defaults-save. MESITA-5586 (Pato, 2026-12-04, Genesis B1:
// "the four prices are global configuration, editable without a deploy"):
// the voucher prices are edited here too, a base per currency and a
// multiplier per voucher. MESITA-6354: prices, bonuses and the fee moved
// to Admin › Pricing; this page keeps the catalog, the order and the rules.
// MESITA-6873 (Pato, 2026-12-13: "merge offers and pricing into Payments in
// admin"): Offers and Pricing are one page, Payments, at /payments. The
// prices come first (set them), then what they make, the money rules and how
// it is going. /payments-config and /pricing redirect here (next.config.ts).
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  // MESITA-5603: `?ticket=` opens one voucher purchase's ticket in the sales card.
  const { ticket: ticketParam } = await searchParams;
  const ticketId = typeof ticketParam === "string" && UUID.test(ticketParam) ? ticketParam : null;
  const [pricing, funnel, res, stats, sales, money, copy, ticket, issues] = await Promise.all([
    getPricing(),
    getPricingFunnel(),
    getVoucherPrices(),
    getBillOfferStats(),
    getVoucherSales(),
    getMoneyConfig(),
    getCheckoutCopy(),
    ticketId ? getVoucherTicket(ticketId) : null,
    listMoneyIssues(),
  ]);
  // THE ORDER (MESITA-5718): an open dispute first, then five groups, each
  // under its own small heading: the prices (Small and Big, the price to add
  // a place, Premier), what every place sells
  // (which voucher a preview shows), the money rules (the switches, the
  // legal lines), how it is going (sales, the Pay Bill offer, money issues),
  // and adds and Premier (adds per week, the funnels, Premier subscriptions).
  // The anchors (#money, #checkout-copy, #voucher-sales, #money-issues, ...)
  // are stable: links elsewhere point at them.
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Payments"
        description="Every price on Mesita, set by hand, and the same offer at every place: the vouchers, the money rules and how sales are going. A price save is the price everywhere at the next read; a purchase already started keeps its own."
      />
      {/* MESITA-5138: the chargeback alert, first; hidden when there is none. */}
      {sales.ok ? <VoucherDisputeAlertCard disputes={sales.disputes} /> : <Notice>Couldn&apos;t load voucher disputes: {sales.error}</Notice>}

      {/* PRICES (MESITA-6354): Small and Big, the price to add a place,
          Premier. Read-only cards left (MESITA-7271). */}
      <Group id="payments-prices" title="Prices">
        {pricing.ok ? (
          <PricingClient initial={pricing.pricing} />
        ) : (
          <Notice>Couldn&apos;t load the prices: {pricing.error}</Notice>
        )}
      </Group>

      <Group id="offers-sells" title="What every place sells">
        {/* THE PREVIEW ORDER, editable (MESITA-5134): Home's
            card, Search, the Wallet and the place screen show one voucher. */}
        <PreviewOrderCard
          initial={res.ok ? res.preview_order : null}
          bonusBps={
            res.ok && res.cashback_defaults
              ? {
                  voucher_1000: res.cashback_defaults.medium_bonus_bps,
                  voucher_200: res.cashback_defaults.small_bonus_bps,
                  voucher_5000: res.cashback_defaults.big_bonus_bps,
                }
              : {}
          }
        />
      </Group>

      <Group id="offers-rules" title="Money rules">
        {/* MESITA-5595: the money section of app_config, for every place: the
            buying pause, the wallets, the pay window, the Pay Bill graces,
            and today's ECB rate, read-only. */}
        <MoneyConfigCard
          initialConfig={money.ok ? money.config : null}
          initialUpdatedAt={money.ok ? money.updatedAt : null}
          initialLimits={money.ok ? money.limits : null}
          initialFx={money.ok ? money.fx : null}
          loadError={money.ok ? null : money.error}
        />
        {/* MESITA-5653: the legal lines about refunds and invoices, in English
            and Spanish: the `checkout_copy` section, edited without a deploy. */}
        <CheckoutCopyCard
          initial={copy.ok ? { config: copy.config, maxChars: copy.maxChars, updatedAt: copy.updatedAt } : null}
          loadError={copy.ok ? null : copy.error}
        />
      </Group>

      <Group id="offers-going" title="How it is going">
        {/* MESITA-5138: counts and money, Small/Medium/Big, by week (Welcome only for old sales). */}
        {sales.ok ? (
          <VoucherSalesCard capped={sales.capped} weeks={sales.weeks} windowWeeks={sales.window_weeks} purchases={sales.purchases} ticket={ticket} />
        ) : (
          <Notice>Couldn&apos;t load voucher sales: {sales.error}</Notice>
        )}
        <BillOfferStatsCard stats={stats} />
        {/* MESITA-5706: Money issues left the rail for this card: the nightly
            check, stuck purchases and payments, with Retry settle
            and Mark resolved. `/money-issues` lands on its anchor. */}
        <MoneyIssuesCard initial={issues.ok ? issues : null} loadError={issues.ok ? null : issues.error} />
      </Group>

      {/* Adds and Premier (MESITA-6390, MESITA-6474, MESITA-6465): places
          added per week, the add and upgrade funnels, Premier subscriptions. */}
      <Group id="payments-adds" title="Adds and Premier">
        {pricing.ok ? <AddsPerWeekCard funnel={pricing.pricing.add_funnel ?? null} /> : null}
        <FunnelCard funnel={funnel.ok ? funnel.funnel : null} error={funnel.ok ? null : funnel.error} />
        <PremierOpsCard />
      </Group>

      <FaqCard items={OFFERS_FAQS} />
    </PageContainer>
  );
}

/** A group of cards under one small heading. */
function Group({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-muted-foreground type-label font-semibold">
        {title}
      </h2>
      <div className="flex flex-col gap-6 sm:gap-8">{children}</div>
    </section>
  );
}
