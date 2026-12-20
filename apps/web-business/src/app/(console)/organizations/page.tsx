import { redirect } from "next/navigation";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { getOrganization } from "@/lib/api/organization";
import { ORGANIZATIONS, organizationHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("account.organizationsTitle"); } };

// The Organizations page with none named: it opens your own (MESITA-7469:
// everyone has one, made here if it is missing). The page itself lists every
// organization you are in (MESITA-7533).
export default async function OrganizationsPage() {
  const [r, t] = await Promise.all([getOrganization(null), getServerT()]);
  if (r.ok) redirect(organizationHref(r.data.organization.id));
  return (
    <>
      <PageHeader title={t("account.organizationsTitle")} sub={t("organization.sub")} />
      <LoadFailed title={t("organization.loadError")} message={r.error} retryHref={ORGANIZATIONS} />
    </>
  );
}
