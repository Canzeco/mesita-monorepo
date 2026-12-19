import { notFound } from "next/navigation";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { DeleteOrganization } from "@/components/organization/DeleteOrganization";
import { HandoverCard } from "@/components/organization/HandoverCard";
import { JoinRequestsCard } from "@/components/organization/JoinRequestsCard";
import { OrganizationNameCard } from "@/components/organization/OrganizationNameCard";
import { OrganizationPlacesCard } from "@/components/organization/OrganizationPlacesCard";
import { LanguageRow } from "@/components/shell/LanguageRow";
import { TeamCard } from "@/components/team/TeamCard";
import { getServerT } from "@/i18n/server";
import { getOrganization } from "@/lib/api/organization";
import { organizationHref } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("organization.label.organization"); } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The Organization page (MESITA-7443, Pato 2026-12-18: "org is just a layer to
// hold multiple places"): its name, its one team and its places. No money:
// each place has its own Commerce account. The server 404s anyone with no seat
// on any of its places; only its owner and Mesita staff change it.
export default async function OrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [r, t] = await Promise.all([getOrganization(id), getServerT()]);
  if (!r.ok && r.code === "not_found") notFound();
  if (!r.ok) {
    return (
      <>
        <PageHeader title={t("organization.label.organization")} sub={t("organization.sub")} />
        <LoadFailed title={t("organization.loadError")} message={r.error} retryHref={organizationHref(id)} />
      </>
    );
  }
  const { organization, role, places, members, requests = [], handover = null } = r.data;
  const manages = role === "owner" || role === "superadmin";
  const offeredTo = handover ? members.find((m) => m.consumer_id === handover.consumer_id) : undefined;
  return (
    <>
      <PageHeader title={t("organization.label.organization")} sub={t("organization.sub")} />
      <div className="flex w-full flex-col gap-4 sm:gap-6">
        {handover ? (
          <HandoverCard
            organizationId={organization.id}
            name={organization.name}
            to={offeredTo?.name ?? offeredTo?.email ?? t("general.label.unnamed")}
            toMe={handover.to_me}
            // Only the owner calls it back; the server refuses staff.
            canCancel={members.some((m) => m.me && m.role === "owner")}
            selling={places.filter((p) => p.sells).length}
          />
        ) : null}
        <OrganizationNameCard id={organization.id} name={organization.name} canEdit={manages}>
          {/* MESITA-7453: the language stays in reach here too. */}
          <LanguageRow />
        </OrganizationNameCard>
        {/* Organization, Places, Team: Pato's order (MESITA-7453). */}
        <OrganizationPlacesCard organizationId={organization.id} places={places} canAdd={role === "owner"} canRemove={manages} />
        {requests.length > 0 ? <JoinRequestsCard organizationId={organization.id} requests={requests} /> : null}
        <TeamCard
          key={`${organization.id}:${requests.length}:${handover?.offered_at ?? ""}`}
          organizationId={organization.id}
          canInvite={places.length > 0}
          selling={places.filter((p) => p.sells).length}
        />
        {places.length === 0 && members.some((m) => m.me && m.role === "owner") ? <DeleteOrganization id={organization.id} name={organization.name} /> : null}
      </div>
    </>
  );
}
