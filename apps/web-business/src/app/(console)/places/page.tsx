import { redirect } from "next/navigation";
import { getOrganization } from "@/lib/api/organization";
import { getIdentityCached } from "@/lib/identity";
import { getServerT } from "@/i18n/server";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { PLACES, organizationHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.places"); } };

// Places is the first pill of the organization's page (MESITA-7545, Pato
// 2026-12-20: "merge organization and places into one button, and the same
// page"). This address opens it: your own organization, or, when yours holds
// no place and you run places in someone else's, that one. The query goes
// along, so a Checkout return (?place_create) still opens its claim.
export default async function PlacesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [identity, own, t, sp] = await Promise.all([getIdentityCached(), getOrganization(null), getServerT(), searchParams]);
  const run = identity.ok ? identity.data.places.filter((p) => p.state === "owner" && p.organization_id) : [];
  const ownId = own.ok ? own.data.organization.id : null;
  const id = ownId && (run.length === 0 || run.some((p) => p.organization_id === ownId)) ? ownId : (run[0]?.organization_id ?? ownId);
  if (id) {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string") query.set(k, v);
    redirect(`${organizationHref(id)}${query.size > 0 ? `?${query}` : ""}`);
  }
  return (
    <>
      <PageHeader title={t("common.label.places")} sub={t("places.sub")} />
      <LoadFailed title={t("places.loadError")} message={own.ok ? "" : own.error} retryHref={PLACES} />
    </>
  );
}
