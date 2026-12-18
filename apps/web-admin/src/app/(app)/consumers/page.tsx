import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { listConsumers } from "./actions";
import { ConsumersClient } from "./ConsumersClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function ConsumersPage() {
  const res = await listConsumers();
  return (
    <ConfigPageLayout title="Consumers" description="Every guest on Mesita, newest first.">
      <ConsumersClient initialConsumers={res.ok ? res.consumers : null} loadError={res.ok ? null : res.error} />
      <FaqCard folded items={PAGE_FAQS.consumers} />
    </ConfigPageLayout>
  );
}
