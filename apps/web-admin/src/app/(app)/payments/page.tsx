import { CoinsIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import {
  Chip,
  EmptyState,
  FaqCard,
  Notice,
  PageContainer,
  PageHeader,
  SectionCard,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/admin-ui";
import { getBillOfferStats, getVoucherPrices, getVoucherSales, getVoucherTicket, type VoucherPriceRow, type VoucherPrices } from "./actions";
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
import { voucherCostLines } from "./package-rules";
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

const NAME: Record<string, string> = {
  voucher_200: "Small",
  voucher_1000: "Medium",
  voucher_5000: "Big",
};
// The sizes; no Welcome in the MVP (MESITA-6212), so it is never listed.
// Medium is off sale (MESITA-6667) and stays listed, said so: its numbers
// are still on the row.
const ORDER = ["voucher_200", "voucher_1000", "voucher_5000"];
const WHO: Record<string, string> = {
  voucher_200: "As many as they like",
  voucher_1000: "Off sale",
  voucher_5000: "One per purchase",
};

const wait = (sec: number) => (sec <= 0 ? "At once" : sec % 3600 === 0 ? `${sec / 3600} h` : `${Math.round(sec / 60)} min`);

/** When a voucher's money is spendable (MESITA-6007): the paid part, then the
 *  bonus, which waits (MESITA-5145: 3 hours). An older server that sends no
 *  bonus wait names only the paid part. */
function readyText(v: VoucherPriceRow): string {
  const paid = v.available_after_sec <= 0 ? "Paid part at once" : `Paid part after ${wait(v.available_after_sec)}`;
  const b = v.bonus_after_sec;
  if (typeof b !== "number" || !Number.isFinite(b)) return paid;
  return b <= 0 ? `${paid} · bonus at once` : `${paid} · bonus after ${wait(b)}`;
}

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
  const rows: VoucherPriceRow[] = res.ok
    ? [...res.vouchers]
        // Only what sells is listed, and never Welcome (MESITA-6212).
        .filter((v) => v.on_sale && ORDER.includes(v.key))
        .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))
    : [];
  // THE ORDER (MESITA-5718, design pass; Prices since MESITA-6873, Adds and
  // Premier since MESITA-6390): an open dispute first, then five groups, each
  // under its own small heading: the prices (the vouchers, Mesita's fee, the
  // price to add a place, Premier, the credit lines), what every place sells
  // (the catalog the prices make, what it costs a place, which voucher a
  // preview shows), the money rules (the switches, the legal lines, the
  // currencies), how it is going (sales, the Pay Bill offer, money issues),
  // and adds and Premier (adds per week, the funnels, Premier subscriptions).
  // The anchors (#money, #checkout-copy, #voucher-sales, #money-issues, ...)
  // are unchanged.
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Payments"
        description="Every price on Mesita, set by hand, and the same offer at every place: the vouchers, the money rules and how sales are going. A price save is the price everywhere at the next read; a purchase already started keeps its own."
      />
      {/* MESITA-5138: the chargeback alert, first; hidden when there is none. */}
      {sales.ok ? <VoucherDisputeAlertCard disputes={sales.disputes} /> : <Notice>Couldn&apos;t load voucher disputes: {sales.error}</Notice>}

      {/* PRICES (MESITA-6354, on this page since MESITA-6873): the vouchers,
          Mesita's fee, the price to add a place, Premier, the credit lines. */}
      <Group id="payments-prices" title="Prices">
        {pricing.ok ? (
          <PricingClient initial={pricing.pricing} />
        ) : (
          <Notice>Couldn&apos;t load the prices: {pricing.error}</Notice>
        )}
      </Group>

      <Group id="offers-sells" title="What every place sells">
        {/* MESITA-4698: Stage 1 of a place's Offers; editable since MESITA-4700. */}
        <VouchersCard res={res} rows={rows} />
        {/* WHAT EACH VOUCHER COSTS THE PLACE (MESITA-5145): from the one global
            row (cashback_defaults) and the catalog's MXN prices, in the page. */}
        {res.ok && res.cashback_defaults ? (
          <SectionCard icon={<CoinsIcon aria-hidden />} title="Cost to the place" subtitle="The bonus is paid in food, at menu prices.">
            <ul className="divide-border mt-4 flex flex-col divide-y text-sm" data-admin-voucher-cost>
              {voucherCostLines(res.cashback_defaults, rows).map((l) => (
                <li key={l.key} className="py-2 first:pt-0 last:pb-0" data-voucher-cost={l.key}>
                  {l.text}
                </li>
              ))}
            </ul>
          </SectionCard>
        ) : null}
        {/* THE PREVIEW ORDER (MESITA-5134; editable since MESITA-5158): Home's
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
        {res.ok && res.currency_list.length > 0 ? <CurrenciesCard list={res.currency_list} unsupported={res.unsupported} /> : null}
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
            check, stuck purchases and payments, with Retry settle, Refund
            (staff only) and Mark resolved. `/money-issues` lands on its anchor. */}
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

type PricesRead = Awaited<ReturnType<typeof getVoucherPrices>>;

/** The catalog every place sells from, read-only: a table from `sm`, one
 *  stacked row per voucher on a phone, so nothing scrolls sideways at 375 px.
 *  Only vouchers on sale are listed, so no row carries a status. */
function VouchersCard({ res, rows }: { res: PricesRead; rows: VoucherPriceRow[] }) {
  return (
    <SectionCard
      icon={<TicketIcon aria-hidden />}
      title="Vouchers"
      subtitle={
        res.ok
          ? `What the prices and the package make. A place sells vouchers in its own currency (${res.currencies.join(", ")}). Mesita's fee today: ${res.fee_bps / 100}% of the price (Mesita's fee, under Money rules).`
          : undefined
      }
    >
      {!res.ok ? (
        <Notice className="mt-4">Couldn&apos;t load the voucher catalog: {res.error}</Notice>
      ) : rows.length === 0 ? (
        <EmptyState className="mt-2">No voucher is on sale.</EmptyState>
      ) : (
        <>
          <ul className="divide-border border-border mt-4 flex flex-col divide-y rounded-xl border sm:hidden" data-admin-voucher-prices-list>
            {rows.map((v) => (
              <li key={v.key} className="flex flex-col gap-1 px-4 py-3 text-sm" data-voucher={v.key}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{NAME[v.key] ?? v.key}</span>
                  <span className="text-muted-foreground tabular-nums">+{v.bonus_bps / 100}% bonus</span>
                </div>
                {res.currencies.map((c) => {
                  const p = v.prices[c];
                  return p ? (
                    <p key={c} className="tabular-nums">
                      Pays {moneyLabel(p.price_cents, c)}, gets {moneyLabel(p.credit_cents, c)}
                    </p>
                  ) : null;
                })}
                <p className="text-muted-foreground">
                  {WHO[v.key] ?? ""} · {readyText(v)}
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-4 hidden sm:block">
            <Table className="min-w-[640px]" data-admin-voucher-prices>
              <THead>
                <Tr>
                  <Th>Voucher</Th>
                  <Th numeric>Bonus</Th>
                  {res.currencies.map((c) => (
                    <Th key={c} numeric>
                      {c} · pays → gets
                    </Th>
                  ))}
                  <Th>Ready</Th>
                  <Th>Who</Th>
                </Tr>
              </THead>
              <TBody>
                {rows.map((v) => (
                  <Tr key={v.key} data-voucher={v.key}>
                    <Td className="font-semibold">{NAME[v.key] ?? v.key}</Td>
                    <Td numeric>+{v.bonus_bps / 100}%</Td>
                    {res.currencies.map((c) => {
                      const p = v.prices[c];
                      return (
                        <Td key={c} numeric className="whitespace-nowrap">
                          {p ? `${moneyLabel(p.price_cents, c)} → ${moneyLabel(p.credit_cents, c)}` : "—"}
                        </Td>
                      );
                    })}
                    <Td>{readyText(v)}</Td>
                    <Td className="text-muted-foreground">{WHO[v.key] ?? ""}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        </>
      )}
    </SectionCard>
  );
}

type CurrencyRow = VoucherPrices["currency_list"][number];
type UnsupportedRow = VoucherPrices["unsupported"][number];

/** The selling currencies and the regions that are not supported: three
 *  short columns, so the table fits a phone without a minimum width. */
function CurrenciesCard({ list, unsupported }: { list: readonly CurrencyRow[]; unsupported: readonly UnsupportedRow[] }) {
  return (
    <SectionCard
      icon={<CoinsIcon aria-hidden />}
      title="Currencies"
      subtitle="Three countries at launch: Mexico, the United States and Canada, each in its own currency (fixed when the place signs the Loyalty Cards Agreement)."
    >
      <div className="mt-4">
        <Table data-admin-voucher-currencies>
          <THead>
            <Tr>
              <Th>Currency</Th>
              <Th>Country</Th>
              <Th>Status</Th>
            </Tr>
          </THead>
          <TBody>
            {list.map((c) => (
              <Tr key={c.code} data-currency={c.code}>
                <Td className="font-semibold">{c.code}</Td>
                <Td className="text-muted-foreground">{c.country}</Td>
                <Td>{c.selling ? <Chip tone="success">Selling</Chip> : <Chip>Not yet</Chip>}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </div>
      {unsupported.length > 0 ? (
        <div className="mt-4" data-admin-unsupported>
          <p className="text-sm font-semibold">Not supported</p>
          <ul className="text-muted-foreground mt-1 flex flex-col gap-1 text-sm">
            {unsupported.map((u) => (
              <li key={u.region}>
                <span className="text-foreground">{u.region}</span>: {u.why}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-1 text-sm">Places there run Loyalty Cards and cash; no vouchers or cards.</p>
        </div>
      ) : null}
    </SectionCard>
  );
}
