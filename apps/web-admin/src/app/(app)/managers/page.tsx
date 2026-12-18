import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { listManagers } from "./actions";
import { ManagersClient } from "./ManagersClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function ManagersPage() {
  const res = await listManagers();
  return (
    <ConfigPageLayout title="Managers" description="Everyone who runs a place on Mesita Business, one row per place.">
      <ManagersClient managers={res.ok ? res.managers : []} loadError={res.ok ? null : `Couldn't load the managers: ${res.error}`} />
      <FaqCard folded items={PAGE_FAQS.managers} />
    </ConfigPageLayout>
  );
}
