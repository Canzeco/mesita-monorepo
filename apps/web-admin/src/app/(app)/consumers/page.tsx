import { PageContainer, PageHeader } from "@/components/admin-ui";
import { listConsumers } from "./actions";
import { ConsumersClient } from "./ConsumersClient";

export const dynamic = "force-dynamic";

export default async function ConsumersPage() {
  const res = await listConsumers();
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader title="Consumers" description="Every guest account on Mesita, newest first, and the VIP invitation codes." />
      <ConsumersClient
        initialCodes={res.ok ? res.codes : null}
        initialConsumers={res.ok ? res.consumers : null}
        loadError={res.ok ? null : res.error}
      />
    </PageContainer>
  );
}
