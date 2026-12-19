import { ConfigPageLayout } from "@/components/admin-ui";
import { getMoneyConfig } from "../payments/money-config";
import { listLimits } from "./actions";
import { etceteraFaqs } from "./faqs";
import { FeaturesCard } from "./FeaturesCard";
import { LimitsCard } from "./LimitsCard";
import { RESERVATION_LIMITS } from "./security-format";

export const dynamic = "force-dynamic";

// Settings › Etcetera: what has no page of its own. The limits and the
// feature flags, which left Pricing (MESITA-7374). The checkout's legal lines
// left for Translation (Pato, 2026-12-18, MESITA-7449), and the two
// reservation limits for Reservations (MESITA-7452).
export default async function SecurityPage() {
  const [limits, money] = await Promise.all([listLimits(), getMoneyConfig()]);
  return (
    <ConfigPageLayout save faqs={etceteraFaqs(money.ok ? (money.status?.flags ?? []) : [])} title="Etcetera" description="The settings with no page of their own.">
      <LimitsCard
        initial={limits.ok ? limits.limits.filter((l) => !RESERVATION_LIMITS.includes(l.key)) : []}
        loadError={limits.ok ? null : limits.error}
      />
      <FeaturesCard flags={money.ok ? (money.status?.flags ?? null) : null} loadError={money.ok ? null : money.error} />
    </ConfigPageLayout>
  );
}
