import { redirect } from "next/navigation";
import { OrganizationsList } from "@/components/organization/OrganizationsList";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { getOrganization } from "@/lib/api/organization";
import { getIdentityCached } from "@/lib/identity";
import { ORGANIZATIONS, organizationHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("account.organizationsTitle"); } };

// Where you choose an organization (Pato, 2026-12-20, MESITA-7500: the menu's
// first capsule opens this page, it drops no list). Everyone has one of their
// own, made by itself (MESITA-7469): an account the server lists none for yet
// is sent to it, which makes it, as this address always did.
export default async function OrganizationsPage() {
  const [identity, t] = await Promise.all([getIdentityCached(), getServerT()]);
  const organizations = identity.ok ? (identity.data.organizations ?? []) : [];
  if (identity.ok && organizations.length > 0) {
    return (
      <>
        <PageHeader title={t("account.organizationsTitle")} sub={t("organization.sub")} />
        <OrganizationsList organizations={organizations} places={identity.data.places} isSuperAdmin={identity.data.isSuperAdmin} />
      </>
    );
  }
  const r = await getOrganization(null);
  if (r.ok) redirect(organizationHref(r.data.organization.id));
  return (
    <>
      <PageHeader title={t("organization.label.organization")} sub={t("organization.sub")} />
      <LoadFailed title={t("organization.loadError")} message={r.error} retryHref={ORGANIZATIONS} />
    </>
  );
}
