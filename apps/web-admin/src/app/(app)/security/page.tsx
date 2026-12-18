import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";
import { CheckoutCopyCard } from "../payments/CheckoutCopyCard";
import { getCheckoutCopy } from "../payments/checkout-copy";
import { getMoneyConfig } from "../payments/money-config";
import { listLimits } from "./actions";
import { FeaturesCard } from "./FeaturesCard";
import { SecurityClient } from "./SecurityClient";

export const dynamic = "force-dynamic";

// Settings › Etcetera: what has no page of its own. The limits, the feature
// flags and the checkout's legal lines; the last two left Prices
// (MESITA-7374, Pato, 2026-12-18: "Prices is for prices").
export default async function SecurityPage() {
  const [limits, money, copy] = await Promise.all([listLimits(), getMoneyConfig(), getCheckoutCopy()]);
  return (
    <ConfigPageLayout title="Etcetera" description="The settings with no page of their own.">
      <SecurityClient
        initialLimits={limits.ok ? { limits: limits.limits, hits: limits.hits, hitsCap: limits.hitsCap } : null}
        limitsError={limits.ok ? null : limits.error}
      />
      <FeaturesCard flags={money.ok ? (money.status?.flags ?? null) : null} loadError={money.ok ? null : money.error} />
      <CheckoutCopyCard
        initial={copy.ok ? { config: copy.config, maxChars: copy.maxChars, updatedAt: copy.updatedAt } : null}
        loadError={copy.ok ? null : copy.error}
      />
      <FaqCard folded items={PAGE_FAQS.etcetera} />
    </ConfigPageLayout>
  );
}
