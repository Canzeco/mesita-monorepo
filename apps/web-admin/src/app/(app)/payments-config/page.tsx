import { CoinsIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import {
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
import { getBillOfferStats, getVoucherPrices, getVoucherSales, getVoucherTicket, type VoucherPriceRow } from "./actions";
import { CashbackDefaultsCard, type PackagePriceLabels } from "./CashbackDefaultsCard";
import { VoucherPricesCard } from "./VoucherPricesCard";
import { MoneyConfigCard } from "./MoneyConfigCard";
import { getMoneyConfig } from "./money-config";
import { FeeRangeCard } from "./FeeRangeCard";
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

// ADMIN › OFFERS (Pato, 2026-11-14, MESITA-3918: "create a new page in
// Admin called Payments, there create a subsection called Vouchers ... like a
// table for each value"). Every number comes from the server
// (admin-voucher-prices-get); the cards save through
// admin-cashback-defaults-save. MESITA-5586 (Pato, 2026-12-04, Genesis B1:
// "the four prices are global configuration, editable without a deploy"):
// the voucher prices are edited here too, a base per currency and a
// multiplier per voucher (VoucherPricesCard).
export const dynamic = "force-dynamic";

const NAME: Record<string, string> = {
  voucher_welcome: "Welcome",
  voucher_200: "Small",
  voucher_1000: "Medium",
  voucher_5000: "Big",
};
// Welcome, then the sizes (MESITA-4645: "WELCOME AND THEN THE OTHER BONUSES").
const ORDER = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];
const WHO: Record<string, string> = {
  voucher_welcome: "A guest's first time at each place, once",
  voucher_200: "As many as they like",
  voucher_1000: "As many as they like",
  voucher_5000: "One per purchase",
};

const BONUS_FIELD = {
  voucher_welcome: "welcome_bonus_bps",
  voucher_200: "small_bonus_bps",
  voucher_1000: "medium_bonus_bps",
  voucher_5000: "big_bonus_bps",
} as const;

/** Each voucher's price in every selling currency, for the package card. */
function priceLabelsOf(rows: readonly VoucherPriceRow[], currencies: readonly string[]): PackagePriceLabels {
  const out: PackagePriceLabels = {};
  for (const v of rows) {
    const field = BONUS_FIELD[v.key as keyof typeof BONUS_FIELD];
    if (!field) continue;
    out[field] = currencies.flatMap((c) => (v.prices[c] ? [moneyLabel(v.prices[c].price_cents, c)] : [])).join(" · ");
  }
  return out;
}

const wait = (sec: number) => (sec <= 0 ? "At once" : sec % 3600 === 0 ? `${sec / 3600} h` : `${Math.round(sec / 60)} min`);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PaymentsConfigPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  // MESITA-5603: `?ticket=` opens one voucher purchase's ticket in the sales card.
  const { ticket: ticketParam } = await searchParams;
  const ticketId = typeof ticketParam === "string" && UUID.test(ticketParam) ? ticketParam : null;
  const [res, stats, sales, money, copy, ticket, issues] = await Promise.all([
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
        // Only what sells is listed: Welcome is a voucher again (MESITA-5124).
        .filter((v) => v.on_sale && ORDER.includes(v.key))
        .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))
    : [];
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Offers" description="The same rates at every place: four vouchers, each switched on or off by the place. Cashback is off in the MVP. The voucher prices and the money switches are set here too, for every place." />
      {/* MESITA-5138: the chargeback alert, first — Big ($MX10,000 at +50%) first within it. */}
      {sales.ok ? <VoucherDisputeAlertCard disputes={sales.disputes} /> : <Notice>Couldn&apos;t load voucher disputes: {sales.error}</Notice>}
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
      {/* MESITA-5409: Mesita's fee range (Credits Limit is now Manage › Credit lines). */}
      <FeeRangeCard initial={res.ok ? res.fee_range : null} />
      {/* MESITA-4698: Stage 1 of a place's Offers; editable since MESITA-4700. */}
      <CashbackDefaultsCard initial={res.ok ? res.cashback_defaults : null} priceLabels={res.ok ? priceLabelsOf(rows, res.currencies) : {}} />
      {/* MESITA-5586: the voucher prices, a base per currency and a
          multiplier per voucher; a save is the price at the next read. */}
      <VoucherPricesCard initial={res.ok ? res.price_config : null} limits={res.ok ? res.price_limits : null} stamp={res.ok ? res.price_stamp : null} />
      {/* THE PREVIEW ORDER (MESITA-5134; editable since MESITA-5158): Home's
          card, Search, the Wallet and the place screen show one voucher. */}
      <PreviewOrderCard
        initial={res.ok ? res.preview_order : null}
        bonusBps={
          res.ok && res.cashback_defaults
            ? {
                voucher_welcome: res.cashback_defaults.welcome_bonus_bps,
                voucher_1000: res.cashback_defaults.medium_bonus_bps,
                voucher_200: res.cashback_defaults.small_bonus_bps,
                voucher_5000: res.cashback_defaults.big_bonus_bps,
              }
            : {}
        }
      />
      {/* MESITA-5653: the legal lines about refunds and invoices, in English
          and Spanish: the `checkout_copy` section, edited without a deploy. */}
      <CheckoutCopyCard
        initial={copy.ok ? { config: copy.config, maxChars: copy.maxChars, updatedAt: copy.updatedAt } : null}
        loadError={copy.ok ? null : copy.error}
      />
      {/* WHAT EACH VOUCHER COSTS THE PLACE (MESITA-5145): from the one global
          row (cashback_defaults) and the catalog's MXN prices, in the page. */}
      {res.ok && res.cashback_defaults ? (
        <SectionCard icon={<CoinsIcon aria-hidden />} title="Cost to the place" subtitle="The bonus is paid in food, at menu prices.">
          <ul className="mt-4 flex flex-col gap-1 text-sm" data-admin-voucher-cost>
            {voucherCostLines(res.cashback_defaults, rows).map((l) => (
              <li key={l.key} data-voucher-cost={l.key}>
                {l.text}
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
      <BillOfferStatsCard stats={stats} />
      {/* MESITA-5138: counts and money, Welcome/Small/Medium/Big, by week. */}
      {sales.ok ? (
        <VoucherSalesCard weeks={sales.weeks} windowWeeks={sales.window_weeks} purchases={sales.purchases} ticket={ticket} />
      ) : (
        <Notice>Couldn&apos;t load voucher sales: {sales.error}</Notice>
      )}
      {/* MESITA-5706: Money issues left the rail for this card, under the
          sales: the nightly check, stuck purchases and payments, with Retry
          settle, Refund (staff only) and Mark resolved. `/money-issues`
          lands on its anchor. */}
      <MoneyIssuesCard initial={issues.ok ? issues : null} loadError={issues.ok ? null : issues.error} />
      <SectionCard
          icon={<TicketIcon aria-hidden />}
          title="Vouchers"
          subtitle={
            res.ok
              ? `A place sells vouchers in its own currency (${res.currencies.join(", ")}). Mesita's fee today: ${res.fee_bps / 100}% of the price (see Mesita's fee below).`
              : undefined
          }
        >
          {res.ok ? (
            <div className="mt-4">
              <Table className="min-w-[640px]" data-admin-voucher-prices>
                <THead>
                  <Tr>
                    <Th>Voucher</Th>
                    <Th>Bonus</Th>
                    {res.currencies.map((c) => (
                      <Th key={c} numeric>
                        {c} · pays → gets
                      </Th>
                    ))}
                    <Th>Ready</Th>
                    <Th>Who</Th>
                    <Th>Status</Th>
                  </Tr>
                </THead>
                <TBody>
                  {rows.map((v) => (
                    <Tr key={v.key} data-voucher={v.key}>
                      <Td className="font-semibold">{NAME[v.key] ?? v.key}</Td>
                      <Td className="tabular-nums">+{v.bonus_bps / 100}%</Td>
                      {res.currencies.map((c) => {
                        const p = v.prices[c];
                        return (
                          <Td key={c} numeric className="whitespace-nowrap">
                            {p ? `${moneyLabel(p.price_cents, c)} → ${moneyLabel(p.credit_cents, c)}` : "—"}
                          </Td>
                        );
                      })}
                      <Td className="whitespace-nowrap">{wait(v.available_after_sec)}</Td>
                      <Td className="text-muted-foreground">{WHO[v.key] ?? ""}</Td>
                      <Td className="whitespace-nowrap">{v.on_sale ? "On sale" : "Off sale"}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : (
            <Notice className="mt-4">Couldn&apos;t load the voucher catalog: {res.error}</Notice>
          )}
      </SectionCard>
      {res.ok && res.currency_list.length > 0 ? (
          <SectionCard
            icon={<CoinsIcon aria-hidden />}
            title="Currencies"
            subtitle="Three countries at launch: Mexico, the United States and Canada, each in its own currency (fixed when the place signs the Loyalty Cards Agreement)."
          >
            <div className="mt-4">
              <Table className="min-w-[640px]" data-admin-voucher-currencies>
                <THead>
                  <Tr>
                    <Th>Currency</Th>
                    <Th>Country</Th>
                    <Th>Status</Th>
                  </Tr>
                </THead>
                <TBody>
                  {res.currency_list.map((c) => (
                    <Tr key={c.code} data-currency={c.code}>
                      <Td className="font-semibold">{c.code}</Td>
                      <Td className="text-muted-foreground">{c.country}</Td>
                      <Td className={c.selling ? "font-semibold whitespace-nowrap" : "text-muted-foreground whitespace-nowrap"}>
                        {c.selling ? "Selling" : "Not yet"}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
            {res.unsupported.length > 0 ? (
              <div className="mt-4" data-admin-unsupported>
                <p className="text-sm font-semibold">Not supported</p>
                <ul className="text-muted-foreground mt-1 flex flex-col gap-1 text-sm">
                  {res.unsupported.map((u) => (
                    <li key={u.region}>
                      <span className="text-foreground">{u.region}</span>: {u.why}
                    </li>
                  ))}
                </ul>
                <p className="text-muted-foreground mt-1 text-sm">Places there run Loyalty Cards and cash; no vouchers or cards.</p>
              </div>
            ) : null}
          </SectionCard>
      ) : null}
      <FaqCard items={OFFERS_FAQS} />
    </PageContainer>
  );
}
