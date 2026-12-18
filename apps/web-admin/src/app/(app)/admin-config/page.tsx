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
        description="Manage who has admin access. Super-admins only."
    >
      <AdminConfigClient
        initialAdmins={res.ok ? res.admins : []}
        self={res.ok ? res.self : null}
        loadError={res.ok ? null : res.error}
      />
      <FaqCard folded items={PAGE_FAQS.admins} />
    </ConfigPageLayout>
  );
}
