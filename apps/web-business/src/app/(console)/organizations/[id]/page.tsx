import { notFound } from "next/navigation";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { PlacesBody } from "@/components/claim/PlacesBody";
import { JoinRequestsCard } from "@/components/organization/JoinRequestsCard";
import { OrganizationMark } from "@/components/organization/OrganizationMark";
import { type OrganizationRow, OrganizationsList } from "@/components/organization/OrganizationsList";
import { PlaceOffersCard } from "@/components/organization/PlaceOffersCard";
import { TeamCard } from "@/components/team/TeamCard";
import { getServerT } from "@/i18n/server";
import { getOrganization } from "@/lib/api/organization";
import { getIdentityCached } from "@/lib/identity";
import { ROLE_LABEL, ROLE_ORDER, type SeatRole, roleLabel } from "@/lib/roles";
import { organizationHref } from "@/lib/routes";
import { ShellPlaceIn } from "@/lib/shell-place";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.places"); } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One page for an organization and its places, with no subpages (Pato,
// 2026-12-20, MESITA-7548: "or you know what, no subpages", "cleaner, more
// modular"; three pills before, MESITA-7545). The header is the organization:
// its logo, its name, whose it is, how many places and people. Then three
// modules, each a white box with its title, its count, its one button and a
// table:
//   Places        its places, and what waits for an answer · Add a place
//   Team          its people and open invites · Invite
//   Organization  the organizations you are in · Edit (logo and name)
// Above them, only when there is one: a place offered to you, and who asks to
// join. No money: each place has its own Commerce account. The server 404s
// anyone with no seat on any of its places; only its owner and Mesita staff
// change it. It is never handed over or deleted (MESITA-7469): what moves is
// a place. Everyone has exactly one of their own.
export default async function OrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [r, identity, t] = await Promise.all([getOrganization(id), getIdentityCached(), getServerT()]);
  if (!r.ok && r.code === "not_found") notFound();
  if (!r.ok) {
    return (
      <>
        <PageHeader title={t("common.label.places")} sub={t("organization.sub")} />
        <LoadFailed title={t("organization.loadError")} message={r.error} retryHref={organizationHref(id)} />
      </>
    );
  }
  const { organization, role, places, members, requests = [] } = r.data;
  const manages = role === "owner" || role === "superadmin";
  const organizations = identity.ok ? (identity.data.organizations ?? []) : [];
  const mine = identity.ok ? identity.data.places : [];
  const run = mine.filter((p) => p.state === "owner");
  // Offers and requests are yours whichever organization is open; they show
  // on your own. The server reads offers with your own.
  const yours = role === "owner";
  const offers = yours ? (r.data.offers ?? []) : [];
  const asked = yours ? mine.filter((p) => p.state !== "owner") : [];
  const you = role === "superadmin" ? t("tabs.label.mesitaStaff") : (roleLabel(role) ?? ROLE_LABEL.viewer);
  const roles: Record<string, string> = {};
  for (const p of run) if (p.role && p.role !== "owner") roles[p.place_id] = roleLabel(p.role) ?? "";
  // Every organization you are in, yours first; the open one too when you
  // have no seat in it (Mesita staff).
  const rows: (OrganizationRow & { order: number })[] = organizations.map((o) => {
    const held = run.filter((p) => p.organization_id === o.id);
    const seat: SeatRole = o.owner ? "owner" : (held.map((p) => p.role ?? "viewer").sort((x, y) => ROLE_ORDER[x] - ROLE_ORDER[y])[0] ?? "viewer");
    return { id: o.id, name: o.name, logo: o.logo, you: roleLabel(seat) ?? ROLE_LABEL.viewer, places: o.id === organization.id ? places.length : held.length, offered: o.owner && o.offered, order: ROLE_ORDER[seat] };
  });
  rows.sort((x, y) => x.order - y.order);
  if (!rows.some((o) => o.id === organization.id)) rows.unshift({ id: organization.id, name: organization.name, logo: organization.logo, you, places: places.length, order: -1 });
  return (
    <>
      <PageHeader
        mark={<OrganizationMark name={organization.name} logo={organization.logo} className="bg-foreground text-wine size-12 text-base sm:size-16 sm:text-xl" />}
        title={organization.name}
        sub={`${yours ? t("organization.yours") : you} · ${t("account.places", { count: places.length })} · ${t("organization.people", { count: members.length })}`}
      />
      <ShellPlaceIn places={places.map((p) => ({ id: p.place_id, name: p.name, photo: p.photo }))} />
      <div className="flex w-full flex-col gap-5">
        {offers.length > 0 ? <PlaceOffersCard offers={offers} /> : null}
        <PlacesBody
          organizationId={organization.id}
          places={places}
          roles={roles}
          you={you}
          asked={asked}
          isSuperAdmin={identity.ok && identity.data.isSuperAdmin}
          canAdd={yours}
          canRemove={manages}
          canMove={yours}
        />
        {requests.length > 0 ? <JoinRequestsCard organizationId={organization.id} requests={requests} places={places.length} /> : null}
        <TeamCard key={`${organization.id}:${requests.length}:${places.length}`} organizationId={organization.id} organizationName={organization.name} canInvite={places.length > 0} />
        <OrganizationsList rows={rows.map(({ order: _order, ...o }) => o)} current={organization.id} canEdit={manages} />
      </div>
    </>
  );
}
