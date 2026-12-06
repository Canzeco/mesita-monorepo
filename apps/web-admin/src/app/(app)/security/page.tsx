import { PageContainer, PageHeader } from "@/components/admin-ui";
import { listLimits, listSecurity } from "./actions";
import { SecurityClient } from "./SecurityClient";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const [security, limits] = await Promise.all([listSecurity(), listLimits()]);
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Limits" description="How often an action may happen before the app refuses it, and who is suspended." />
      <SecurityClient
        initial={security.ok ? security : null}
        loadError={security.ok ? null : security.error}
        initialLimits={limits.ok ? { limits: limits.limits, hits: limits.hits, hitsCap: limits.hitsCap } : null}
        limitsError={limits.ok ? null : limits.error}
      />
    </PageContainer>
  );
}
