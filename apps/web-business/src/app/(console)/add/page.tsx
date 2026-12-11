import { getServerT } from "@/i18n/server";
import { PageHeader } from "@/components/shell/Page";
import { ClaimSearch } from "@/components/claim/ClaimSearch";
import { OnboardingSteps } from "@/components/claim/OnboardingSteps";

// Add a place (MESITA-6273, Pato: "what if i want to add a new place"): its
// own page and rail row, the one way in for a place you don't run yet. The
// search finds it on Mesita or on Google Maps; Claim, or Add and claim, opens
// the claim. Places lists only the places you run.

export const dynamic = "force-dynamic";
export const metadata = { title: "Add a place" };

export default async function AddPlacePage() {
  const t = await getServerT();
  return (
    <>
      <PageHeader title={t("places.addTitle")} sub={t("places.addSub")} />
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
        <OnboardingSteps current={2} />
        <ClaimSearch />
      </div>
    </>
  );
}
