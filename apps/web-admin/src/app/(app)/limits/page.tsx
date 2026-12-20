import { ConfigPageLayout } from "@/components/admin-ui";
import { listLimits } from "./actions";
import { LIMITS_FAQS } from "./faqs";
import { LimitsCard } from "./LimitsCard";
import { RESERVATION_LIMITS } from "./limits-format";

export const dynamic = "force-dynamic";

// Settings › Limits: every rate limit but the two on Reservations
// (MESITA-7452).
export default async function LimitsPage() {
  const limits = await listLimits();
  return (
    <ConfigPageLayout save faqs={LIMITS_FAQS} title="Limits" description="How often each action may happen.">
      <LimitsCard
        initial={limits.ok ? limits.limits.filter((l) => !RESERVATION_LIMITS.includes(l.key)) : []}
        loadError={limits.ok ? null : limits.error}
      />
    </ConfigPageLayout>
  );
}
