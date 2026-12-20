import { notFound } from "next/navigation";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { JoinRequestsCard } from "@/components/organization/JoinRequestsCard";
import { OrganizationNameCard } from "@/components/organization/OrganizationNameCard";
import { OrganizationPlacesCard } from "@/components/organization/OrganizationPlacesCard";
import { OrganizationsList } from "@/components/organization/OrganizationsList";
import { PlaceOffersCard } from "@/components/organization/PlaceOffersCard";
import { LanguageRow } from "@/components/shell/LanguageRow";
import { TeamCard } from "@/components/team/TeamCard";
import { getServerT } from "@/i18n/server";
import { getOrganization } from "@/lib/api/organization";
import { getIdentityCached } from "@/lib/identity";
import { organizationHref } from "@/lib/routes";
import { ShellPlaceIn } from "@/lib/shell-place";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("account.organizationsTitle"); } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The Organizations page (Pato, 2026-12-20, MESITA-7533: "where … you create
// new orgs … and about the invitations"): one page for all of it. The places
// offered to you, the organizations you are in, then the open one: its name,
// who asks to join, and its team with Invite. Its places are on Places, which
// the menu's second capsule opens; Mesita staff looking at an organization
// they do not own find them here. No money: each place has its own Commerce
// account. The server 404s anyone with no seat on any of its places; only its
// owner and Mesita staff change it. It is never handed over or deleted
// (MESITA-7469): what moves is a place.
export default async function OrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [r, identity, t] = await Promise.all([getOrganization(id), getIdentityCached(), getServerT()]);
  if (!r.ok && r.code === "not_found") notFound();
  if (!r.ok) {
    return (
      <>
        <PageHeader title={t("account.organizationsTitle")} sub={t("organization.sub")} />
        <LoadFailed title={t("organization.loadError")} message={r.error} retryHref={organizationHref(id)} />
      </>
    );
  }
  const { organization, role, places, requests = [] } = r.data;
  const manages = role === "owner" || role === "superadmin";
  const organizations = identity.ok ? (identity.data.organizations ?? []) : [];
  // Offers are yours whichever organization is open, and the server reads
  // them with your own.
  const own = organizations.find((o) => o.owner);
  const mine = own?.offered && own.id !== id ? await getOrganization(own.id) : r;
  const offers = mine.ok ? (mine.data.offers ?? []) : [];
  return (
    <>
      <PageHeader title={t("account.organizationsTitle")} sub={t("organization.sub")} />
      <ShellPlaceIn places={places.map((p) => ({ id: p.place_id, name: p.name, photo: p.photo }))} />
      <div className="flex w-full flex-col gap-7">
        {offers.length > 0 ? <PlaceOffersCard offers={offers} /> : null}
        {identity.ok && organizations.length > 0 ? <OrganizationsList organizations={organizations} places={identity.data.places} current={organization.id} /> : null}
        <OrganizationNameCard key={organization.id} id={organization.id} name={organization.name} canEdit={manages}>
          {/* MESITA-7453: the language stays in reach here too. */}
          <LanguageRow />
        </OrganizationNameCard>
        {role === "superadmin" && organization.id !== own?.id ? (
          <OrganizationPlacesCard organizationId={organization.id} title={`${organization.name} · ${t("common.label.places")}`} places={places} canRemove canMove={false} />
        ) : null}
        {requests.length > 0 ? <JoinRequestsCard organizationId={organization.id} name={organization.name} requests={requests} places={places.length} /> : null}
        <TeamCard
          key={`${organization.id}:${requests.length}:${places.length}`}
          organizationId={organization.id}
          organizationName={organization.name}
          canInvite={places.length > 0}
        />
      </div>
    </>
  );
}
