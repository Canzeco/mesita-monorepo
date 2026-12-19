import { PageHeader } from "@/components/shell/Page";
import { OrganizationSetup } from "@/components/organization/OrganizationSetup";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("organization.label.organization"); } };

// Name a business, and say which places and people are in it (MESITA-7443).
// The shell shows the same step by itself to an owner whose places have none;
// this address is for anyone who opens it on purpose, Mesita staff included.
export default function OrganizationsPage() {
  return (
    <>
      <PageHeader title={word("organization.label.organization")} sub={word("organization.sub")} />
      <OrganizationSetup />
    </>
  );
}
