import Link from "next/link";
import { CaretRightIcon, CoinsIcon, GaugeIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import {
  FaqCard,
  FOCUS_RING_CLASS,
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
import { getBillOfferStats, getVoucherPrices, getVoucherSales, type VoucherPriceRow } from "./actions";
import { CashbackDefaultsCard } from "./CashbackDefaultsCard";
import { PreviewOrderCard } from "./PreviewOrderCard";
import { BillOfferStatsCard } from "./BillOfferStatsCard";
import { VoucherSalesCard } from "./VoucherSalesCard";
import { VoucherDisputeAlertCard } from "./VoucherDisputeAlertCard";
import { voucherCostLines } from "./package-rules";
import { OFFERS_FAQS } from "./faqs";

// ADMIN › PAYMENTS (Pato, 2026-11-14, MESITA-3918: "create a new page in
// Admin called Payments, there create a subsection called Vouchers ... must
// not be directly configurable but must be visible. like a table for each
// value"). Every number comes from the server's catalog (_shared/money.ts);
// nothing here writes.
export const dynamic = "force-dynamic";

const NAME: Record<string, string> = {
  voucher_welcome: "Welcome",
  voucher_200: "Small",
  voucher_1000: "Medium",
  voucher_5000: "Big",
};
// Welcome, then the sizes (MESITA-4645: "WELCOME AND THEN THE OTHER BONUSES");
// VIP is off sale and not listed (MESITA-5134).
const ORDER = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];
const WHO: Record<string, string> = {
  voucher_welcome: "A guest's first time at each place, once",
  voucher_200: "As many as they like",
  voucher_1000: "As many as they like",
  voucher_5000: "One per purchase",
  voucher_vip: "Only VIP guests (invited by code), one per visit",
};

const wait = (sec: number) => (sec <= 0 ? "At once" : sec % 3600 === 0 ? `${sec / 3600} h` : `${Math.round(sec / 60)} min`);

export default async function PaymentsConfigPage() {
  const [res, stats, sales] = await Promise.all([getVoucherPrices(), getBillOfferStats(), getVoucherSales()]);
  const rows: VoucherPriceRow[] = res.ok
    ? [...res.vouchers]
        // Only what sells is listed: Welcome is a voucher again (MESITA-5124); no VIP (MESITA-4709).
        .filter((v) => v.on_sale && ORDER.includes(v.key))
        .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))
    : [];
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Offers" description="The same rates at every place: four vouchers, each switched on or off by the place. Cashback is off in the MVP. The voucher prices change only in code." />
      {/* MESITA-5138: the chargeback alert, first — Big ($MX10,000 at +50%) first within it. */}
      {sales.ok ? <VoucherDisputeAlertCard disputes={sales.disputes} /> : <Notice>Couldn&apos;t load voucher disputes: {sales.error}</Notice>}
      {/* MESITA-3947: the one editable part of Payments, on its own page. */}
      <Link
        href="/payments-config/credits-limit"
        className={`group block rounded-2xl ${FOCUS_RING_CLASS}`}
        data-admin-credits-limit-link
      >
        <SectionCard
          icon={<GaugeIcon aria-hidden />}
          title="Credits Limit"
          subtitle="The most credit each place may owe its guests: a default per currency, a place's own limit, and who is close to it."
          right={<CaretRightIcon className="text-muted-foreground group-hover:text-foreground h-4 w-4" aria-hidden />}
        />
      </Link>
      {/* MESITA-4698: Stage 1 of a place's Offers; editable since MESITA-4700. */}
      <CashbackDefaultsCard initial={res.ok ? res.cashback_defaults : null} />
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
        <VoucherSalesCard weeks={sales.weeks} windowWeeks={sales.window_weeks} />
      ) : (
        <Notice>Couldn&apos;t load voucher sales: {sales.error}</Notice>
      )}
      <SectionCard
          icon={<TicketIcon aria-hidden />}
          title="Vouchers"
          subtitle={
            res.ok
              ? `A place sells vouchers in its own currency (${res.currencies.join(", ")}). Mesita's fee: ${res.fee_bps / 100}% of the price.`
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
