import { redirect } from "next/navigation";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { getOrganization } from "@/lib/api/organization";
import { ORGANIZATIONS, organizationHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("organization.label.organization"); } };

// Everyone has one organization of their own, made by itself (MESITA-7469):
// this address opens it. Nothing to name, nothing to set up.
export default async function OrganizationsPage() {
  const [r, t] = await Promise.all([getOrganization(null), getServerT()]);
  if (r.ok) redirect(organizationHref(r.data.organization.id));
  return (
    <>
      <PageHeader title={t("organization.label.organization")} sub={t("organization.sub")} />
      <LoadFailed title={t("organization.loadError")} message={r.error} retryHref={ORGANIZATIONS} />
    </>
  );
}
