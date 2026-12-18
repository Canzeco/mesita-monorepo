import { FaqCard, ConfigPageLayout } from "@/components/admin-ui";
import { listAdmins } from "./actions";
import { AdminConfigClient } from "./AdminConfigClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function AdminConfigPage() {
  const res = await listAdmins();
  return (
    <ConfigPageLayout
        title="Admins"
        description="Everyone who can operate this console."
    >
      <AdminConfigClient
        initialAdmins={res.ok ? res.admins : []}
        self={res.ok ? res.self : null}
        loadError={res.ok ? null : `Couldn't load the admins: ${res.error}`}
      />
      <FaqCard folded items={PAGE_FAQS.admins} />
    </ConfigPageLayout>
  );
}
