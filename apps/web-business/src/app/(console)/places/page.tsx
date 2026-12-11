import { redirect } from "next/navigation";
import { getIdentityCached } from "@/lib/identity";
import { getServerT } from "@/i18n/server";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { AddPlaceButton, PlacesBoard } from "@/components/claim/PlacesBoard";
import { ADD_PLACE, PLACES } from "@/lib/routes";

export const dynamic = "force-dynamic";
export const metadata = { title: "Places" };

export default async function PlacesPage() {
  const [identity, t] = await Promise.all([getIdentityCached(), getServerT()]);
  if (!identity.ok) {
    // The header stays and the body is the kit's LoadFailed, as on every
    // other console page (MESITA-5811), under the same sub line (MESITA-5943).
    return (
      <>
        <PageHeader title="Places" sub={t("places.sub")} />
        <LoadFailed title={t("places.loadError")} message={identity.error} retryHref={PLACES} />
      </>
    );
  }
  const { places, isSuperAdmin } = identity.data;

  // A new owner (MESITA-5769): nothing to select and nothing of theirs, so
  // the one next step is Add a place (MESITA-6273). Staff keep the board:
  // their Selected can be a place they opened without a row (MESITA-3590).
  if (places.length === 0 && !isSuperAdmin) redirect(ADD_PLACE);

  // Places is the places you run: the Working on card over Your places
  // (MESITA-3151/3152, redesigned MESITA-6642), Add a place in the header.
  // The search that sat beside them as All (MESITA-3126) is Add a place's
  // own page since MESITA-6273 (Pato: "add a page for new").
  return (
    <>
      <PageHeader title="Places" sub={t("places.sub")} right={<AddPlaceButton />} />
      <PlacesBoard places={places} isSuperAdmin={isSuperAdmin} />
    </>
  );
}
