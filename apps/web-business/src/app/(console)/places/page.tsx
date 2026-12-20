import { getIdentityCached } from "@/lib/identity";
import { getServerT } from "@/i18n/server";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { PlacesBoard } from "@/components/claim/PlacesBoard";
import { ClaimSearch } from "@/components/claim/ClaimSearch";
import { PLACES } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("places.label.explorePlaces"); } };

export default async function PlacesPage() {
  const [identity, t] = await Promise.all([getIdentityCached(), getServerT()]);
  if (!identity.ok) {
    // The header stays and the body is the kit's LoadFailed, as on every
    // other console page (MESITA-5811), under the same sub line (MESITA-5943).
    return (
      <>
        <PageHeader title={t("places.label.explorePlaces")} sub={t("places.sub")} />
        <LoadFailed title={t("places.loadError")} message={identity.error} retryHref={PLACES} />
      </>
    );
  }
  const { places, organizations, isSuperAdmin, inviteError } = identity.data;

  // Explore places (Switch place until MESITA-7498; MESITA-6720, Pato: "add a place and select … must be the
  // same page … the feed also has list of your places"): the search (on
  // Mesita or Google Maps; Claim, or Create and claim) over Your places
  // (the Working on card, then the rows). /add redirects here.
  return (
    <>
      <PageHeader title={t("places.label.explorePlaces")} sub={t("places.sub")} />
      {/* A failed invite read could be why the list is empty: say so (MESITA-6708). */}
      {inviteError ? (
        <p role="alert" className="text-destructive text-sm">
          {inviteError}
        </p>
      ) : null}
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
        <div id="find" className="scroll-mt-24">
          <ClaimSearch />
        </div>
        {places.length > 0 || isSuperAdmin ? <PlacesBoard places={places} isSuperAdmin={isSuperAdmin} organizations={organizations ?? []} /> : null}
      </div>
    </>
  );
}
