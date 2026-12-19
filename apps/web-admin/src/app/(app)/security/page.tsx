import { ConfigPageLayout } from "@/components/admin-ui";
import { getMoneyConfig } from "../payments/money-config";
import { listLimits } from "./actions";
import { etceteraFaqs } from "./faqs";
import { FeaturesCard } from "./FeaturesCard";
import { SecurityClient } from "./SecurityClient";

export const dynamic = "force-dynamic";

// Settings › Etcetera: what has no page of its own. The limits and the
// feature flags, which left Pricing (MESITA-7374). The checkout's legal lines
// left for Translation (Pato, 2026-12-18, MESITA-7449).
export default async function SecurityPage() {
  const [limits, money] = await Promise.all([listLimits(), getMoneyConfig()]);
  return (
    <ConfigPageLayout faqs={etceteraFaqs(money.ok ? (money.status?.flags ?? []) : [])} title="Etcetera" description="The settings with no page of their own.">
      <SecurityClient
        initialLimits={limits.ok ? { limits: limits.limits, hits: limits.hits, hitsCap: limits.hitsCap } : null}
        limitsError={limits.ok ? null : limits.error}
      />
      <FeaturesCard flags={money.ok ? (money.status?.flags ?? null) : null} loadError={money.ok ? null : money.error} />
    </ConfigPageLayout>
  );
}
