import { ConfigPageLayout } from "@/components/admin-ui";
import { listLimits } from "./actions";
import { SecurityClient } from "./SecurityClient";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const limits = await listLimits();
  return (
    <ConfigPageLayout title="Etcetera" description="The settings with no page of their own.">
      <SecurityClient
        initialLimits={limits.ok ? { limits: limits.limits, hits: limits.hits, hitsCap: limits.hitsCap } : null}
        limitsError={limits.ok ? null : limits.error}
      />
    </ConfigPageLayout>
  );
}
