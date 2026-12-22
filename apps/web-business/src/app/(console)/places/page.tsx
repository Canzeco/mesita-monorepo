import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { PlacesBody } from "@/components/claim/PlacesBody";
import { JoinRequestsCard } from "@/components/places/JoinRequestsCard";
import { PlaceOffersCard } from "@/components/places/PlaceOffersCard";
import { getServerT } from "@/i18n/server";
import { getMyPlaces, type OwnedPlace } from "@/lib/api/my-places";
import { getIdentityCached } from "@/lib/identity";
import { ROLE_LABEL, roleLabel } from "@/lib/roles";
import { PLACES } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.places"); } };

// Places (MESITA-7554, Pato 2026-12-20: "solo vamos a tener places, y los
// places son owned a nivel cuenta personal"; the organization's page before,
// MESITA-7548). One page, no subpages:
//   Offered to you  a place someone transfers to you, only when there is one
//   Requests        who asks to join one of your places, only when someone does
//   Find a place    one search, always open, for everyone (MESITA-7559)
//   Your places     every place you are on, and what waits for an answer
//                   You leave the ones that are not yours here.
// Each place's team, and its owner's Transfer and Remove, are the place's
// own: Settings in its menu (MESITA-7660).
export default async function PlacesPage() {
  const [r, identity, t] = await Promise.all([getMyPlaces(), getIdentityCached(), getServerT()]);
  if (!r.ok) {
    return (
      <>
        <PageHeader title={t("common.label.places")} sub={t("owner.sub")} />
        <LoadFailed title={t("owner.loadError")} message={r.error} retryHref={PLACES} />
      </>
    );
  }
  const { places: owned, requests, offers } = r.data;
  const isSuperAdmin = identity.ok && identity.data.isSuperAdmin;
  const mine = identity.ok ? identity.data.places : [];
  const ownedIds = owned.map((p) => p.place_id);
  // The places you are on but do not own: by their name and photo, nothing to remove.
  const seated: OwnedPlace[] = mine
    .filter((p) => p.state === "owner" && !ownedIds.includes(p.place_id))
    .map((p) => ({ place_id: p.place_id, name: p.name, photo: p.photo }));
  const roles: Record<string, string> = {};
  for (const p of mine) if (p.state === "owner" && p.role && p.role !== "owner") roles[p.place_id] = roleLabel(p.role) ?? "";
  const asked = mine.filter((p) => p.state !== "owner");
  const you = isSuperAdmin && owned.length === 0 ? t("tabs.label.mesitaStaff") : (roleLabel("owner") ?? ROLE_LABEL.owner);
  return (
    <>
      <PageHeader title={t("common.label.places")} sub={t("owner.sub")} />
      <div className="flex w-full flex-col gap-5">
        {offers.length > 0 ? <PlaceOffersCard offers={offers} /> : null}
        {requests.length > 0 ? <JoinRequestsCard requests={requests} /> : null}
        <PlacesBody
          places={[...owned, ...seated]}
          owned={ownedIds}
          roles={roles}
          you={you}
          asked={asked}
          isSuperAdmin={isSuperAdmin}
          // MESITA-7700: no link to Commerce's ending page while Payments is off.
          canEnd={identity.ok && identity.data.flags.commerce_terminate === true && identity.data.capabilities.payments}
        />
      </div>
    </>
  );
}
