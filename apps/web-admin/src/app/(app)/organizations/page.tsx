import { ConfigPageLayout } from "@/components/admin-ui";
import { listOrganizations } from "./actions";
import { OrganizationsClient } from "./OrganizationsClient";
import { PAGE_FAQS } from "@/app/(app)/page-faqs";

export const dynamic = "force-dynamic";

export default async function OrganizationsPage() {
  const res = await listOrganizations();
  return (
    <ConfigPageLayout faqs={PAGE_FAQS.organizations} title="Organizations" description="Every business on Mesita Business, its owner and its places.">
      <OrganizationsClient organizations={res.ok ? res.organizations : []} loadError={res.ok ? null : `Couldn't load the organizations: ${res.error}`} />
    </ConfigPageLayout>
  );
}
