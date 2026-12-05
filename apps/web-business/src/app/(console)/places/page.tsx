import { getIdentityCached } from "@/lib/identity";
import { getServerT } from "@/i18n/server";
import { LoadFailed, PageHeader } from "@/components/shell/Page";
import { ClaimSearch } from "@/components/claim/ClaimSearch";
import { OnboardingSteps } from "@/components/claim/OnboardingSteps";
import { PlacesBoard } from "@/components/claim/PlacesBoard";
import { PLACES } from "@/lib/routes";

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
  // the page is the one next step, the search, under the steps of the way
  // in. The Selected and Yours boxes would only be two empty boxes above it
  // (R15 in Docs › Apps). Staff keep the board: their Selected can be a
  // place they opened without a row (MESITA-3590).
  if (places.length === 0 && !isSuperAdmin) {
    return (
      <>
        <PageHeader title="Places" sub={t("places.subNew")} />
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <OnboardingSteps current={2} />
          <ClaimSearch title="find" />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Places" sub={t("places.sub")} />
      {/* Three boxes in two columns (Pato, MESITA-3151/3152): Selected over
          Yours on the left, All (the search, MESITA-3126) on the right. Everyone, staff included,
          claims a place before opening it (MESITA-3142). */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PlacesBoard places={places} isSuperAdmin={isSuperAdmin} />
        <ClaimSearch title="all" />
      </div>
    </>
  );
}
