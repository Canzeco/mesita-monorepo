import { CardGroup, ConfigPageLayout, Notice } from "@/components/admin-ui";
import { MoneyConfigCard } from "./MoneyConfigCard";
import { getMoneyConfig } from "./money-config";
import { pricingFaqs } from "./faqs";
import { getPricing } from "./pricing-actions";
import { PricingClient } from "./PricingClient";

// ADMIN › OFFERS (Pato, 2026-11-14, MESITA-3918: "create a new page in
// Admin called Payments, there create a subsection called Vouchers ... like a
// table for each value"). MESITA-5586 (Pato, 2026-12-04, Genesis B1:
// "the four prices are global configuration, editable without a deploy"):
// the voucher prices are edited here too, a base per currency and a
// multiplier per voucher. MESITA-6354: prices, bonuses and the fee moved
// to Admin › Pricing; this page keeps the catalog, the order and the rules.
// MESITA-6873 (Pato, 2026-12-13: "merge offers and pricing into Payments in
// admin"): Offers and Pricing are one page, Payments, at /payments. The
// prices come first (set them), then what they make, the money rules and how
// it is going. /payments-config and /pricing redirect here (next.config.ts).
export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  const [pricing, money] = await Promise.all([getPricing(), getMoneyConfig()]);
  // Settings only (MESITA-7316): the prices and the money rules. The legal
  // lines are on Translation, the feature flags on Etcetera (MESITA-7374). The Prepay preview order left (MESITA-7319); the stored order stays. Sales, money issues and the funnels
  // are on Activity › Sales. The anchor (#money) is stable.
  return (
    <ConfigPageLayout
      save
        faqs={pricingFaqs(money.ok ? money : null)}
        title="Pricing"
        description="What Mesita sells and for how much, the same at every place."
    >
      {/* PRICES (MESITA-6354): Small, Medium and Big, the price to add a place,
          Premier. Read-only cards left (MESITA-7271). */}
      <CardGroup id="payments-prices" title="Prices">
        {pricing.ok ? (
          <PricingClient initial={pricing.pricing} />
        ) : (
          <Notice>Couldn&apos;t load the prices: {pricing.error}</Notice>
        )}
      </CardGroup>

      <CardGroup id="offers-rules" title="Money rules">
        {/* MESITA-5595: the money section of app_config, for every place: the
            buying pause, the wallets, the pay window and the Pay Bill graces.
            What nobody edits here (the fee, gifts, the caps, the ECB rate) is
            in the FAQs, with today's values (MESITA-7449). */}
        <MoneyConfigCard
          initialConfig={money.ok ? money.config : null}
          initialUpdatedAt={money.ok ? money.updatedAt : null}
          initialLimits={money.ok ? money.limits : null}
          loadError={money.ok ? null : money.error}
        />
      </CardGroup>
    </ConfigPageLayout>
  );
}
