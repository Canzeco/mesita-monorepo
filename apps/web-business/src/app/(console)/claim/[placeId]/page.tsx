import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { findPlaces, type ClaimablePlace } from "@/lib/api/claim";
import { getServerT } from "@/i18n/server";
import { PageHeader } from "@/components/shell/Page";
import { ClaimForm } from "@/components/claim/ClaimForm";
import { OnboardingSteps } from "@/components/claim/OnboardingSteps";
import { capabilityOn, getIdentityCached } from "@/lib/identity";
import { PLACES, placeTabHref, premierWithFlow } from "@/lib/routes";
import { word } from "@/i18n/word";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("claim.label.claimYourPlace"); } };

// The claim as a page (a deep link, Claim again, View on a request under
// review). MESITA-5769: the same column as the dialog, under the steps of the
// way in, with a way back to Places above it.

export default async function ClaimPlacePage({
  params,
  searchParams,
}: {
  params: Promise<{ placeId: string }>;
  searchParams: Promise<{ added?: string; flow?: string }>;
}) {
  const { placeId } = await params;
  const { added, flow } = await searchParams;
  // MESITA-6467: Upgrade's claim carries its flow, so a verified claim
  // continues to the tier (the place's Premier page) on the same flow.
  // MESITA-7700: with Premier off the flow is dropped: the claim is a plain one.
  const [found, t, identity, premierOn] = await Promise.all([findPlaces({ placeId }), getServerT(), getIdentityCached(), capabilityOn("premier")]);
  const flowId = premierOn && typeof flow === "string" && /^[0-9a-f-]{36}$/i.test(flow) ? flow : null;
  if (!found.ok) throw new Error(found.error);
  const hit = found.data[0];
  if (!hit?.id) notFound();
  const place = hit as ClaimablePlace;
  // Consumer's "Manage this place" comes through here (MESITA-3194): an owner
  // has nothing to claim, so they land on the place.
  if (place.mine === "owner") redirect(flowId ? premierWithFlow(place.id, flowId) : placeTabHref(place.id, "profile"));

  return (
    <>
      <PageHeader title={place.name ?? t("places.unnamed")} sub={place.address ?? undefined} />
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <Link href={PLACES} className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 self-start text-ds-subhead font-medium">
          <ArrowLeft className="size-4" aria-hidden />{" "}{t("common.label.places")}
        </Link>
        <OnboardingSteps current={3} />
        {added === "1" ? (
          <p className="border-border bg-muted/50 rounded-xl border px-4 py-3 text-ds-subhead">
            {t("claim.added", { name: place.name ?? t("claim.yourPlace") })}
          </p>
        ) : null}
        <ClaimForm place={place} flowId={flowId} join={(identity.ok && identity.data.places.find((p) => p.place_id === place.id)?.join) || null} />
      </div>
    </>
  );
}
