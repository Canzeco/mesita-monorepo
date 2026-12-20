import { getOrganization } from "@/lib/api/organization";
import { getIdentityCached } from "@/lib/identity";
import { getServerT } from "@/i18n/server";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { PlacesBody } from "@/components/claim/PlacesBody";
import { PLACES } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("common.label.places"); } };

export default async function PlacesPage() {
  const [identity, own, t] = await Promise.all([getIdentityCached(), getOrganization(null), getServerT()]);
  if (!identity.ok) {
    // The header stays and the body is the kit's LoadFailed, as on every
    // other console page (MESITA-5811), under the same sub line (MESITA-5943).
    return (
      <>
        <PageHeader title={t("common.label.places")} sub={t("places.sub")} />
        <LoadFailed title={t("places.loadError")} message={identity.error} retryHref={PLACES} />
      </>
    );
  }
  const { places, organizations, isSuperAdmin, inviteError } = identity.data;

  // Places (Explore places until MESITA-7533; MESITA-6720, Pato: "add a place
  // and select … must be the same page"): the places of the menu's
  // organization with Add a place, which opens the search (Claim, or Add and
  // claim) on top, then your requests (MESITA-7544, PlacesBody).
  // /add redirects here.
  return (
    <>
      <PageHeader title={t("common.label.places")} sub={t("places.sub")} />
      {/* A failed invite read could be why the list is empty: say so (MESITA-6708). */}
      {inviteError ? (
        <p role="alert" className="text-destructive text-sm">
          {inviteError}
        </p>
      ) : null}
      <PlacesBody places={places} isSuperAdmin={isSuperAdmin} organizations={organizations ?? []} ownPlaces={own.ok ? own.data.places : null} />
    </>
  );
}
