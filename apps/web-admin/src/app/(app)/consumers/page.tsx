import { ConfigPageLayout } from "@/components/admin-ui";
import { listConsumers } from "./actions";
import { ConsumersClient } from "./ConsumersClient";

export const dynamic = "force-dynamic";

export default async function ConsumersPage() {
  const res = await listConsumers();
  return (
    <ConfigPageLayout title="Consumers" description="Every guest on Mesita, newest first.">
      <ConsumersClient initialConsumers={res.ok ? res.consumers : null} loadError={res.ok ? null : res.error} />
    </ConfigPageLayout>
  );
}
