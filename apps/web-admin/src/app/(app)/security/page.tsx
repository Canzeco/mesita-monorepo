import { ConfigPageLayout } from "@/components/admin-ui";
import { getMoneyConfig } from "../payments/money-config";
import { etceteraFaqs } from "./faqs";
import { FeaturesCard } from "./FeaturesCard";

export const dynamic = "force-dynamic";

// Settings › Etcetera: what has no page of its own, today the feature flags
// (MESITA-7374). Nothing here is edited, so the page has no Save. The limits
// left for their own page, /limits (MESITA-7532).
export default async function SecurityPage() {
  const money = await getMoneyConfig();
  return (
    <ConfigPageLayout faqs={etceteraFaqs(money.ok ? (money.status?.flags ?? []) : [])} title="Etcetera" description="The settings with no page of their own.">
      <FeaturesCard flags={money.ok ? (money.status?.flags ?? null) : null} loadError={money.ok ? null : money.error} />
    </ConfigPageLayout>
  );
}
