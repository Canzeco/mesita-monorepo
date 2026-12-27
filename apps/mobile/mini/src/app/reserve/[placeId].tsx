import * as Crypto from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ReserveScreen } from "@/features/reservations/screens/reserve-screen";
import { OwnPlaceOnly } from "@/features/wallet";

export { RouteError as ErrorBoundary } from "@/features/auth";

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default function Route() {
  const params = useLocalSearchParams<{
    placeId: string;
    requestId?: string;
    date?: string;
    time?: string;
    party?: string;
    notes?: string;
    /** Mesita One Checkout's return id (MESITA-6289). */
    plan?: string;
  }>();
  const router = useRouter();
  const placeId = one(params.placeId);
  const requestId = one(params.requestId) || Crypto.randomUUID();
  const draft = {
    placeId,
    requestId,
    date: one(params.date),
    time: one(params.time),
    party: one(params.party) || "2",
    notes: one(params.notes),
  };
  // Reserve only at one of the guest's own places (MESITA-8079).
  return (
    <OwnPlaceOnly placeId={placeId}>
    <ReserveScreen
      draft={draft}
      onChange={(next) => router.setParams(next)}
      onBooked={(id) => router.replace({ pathname: "/reservations/[id]", params: { id } })}
      onReschedule={(id) => router.push({ pathname: "/reservations/[id]/reschedule", params: { id } })}
      onOpenReservation={(id) => router.push({ pathname: "/reservations/[id]", params: { id } })}
      onOpenOffers={() => router.push({ pathname: "/place/[id]/offers", params: { id: placeId } })}
      planSession={one(params.plan) || null}
    />
    </OwnPlaceOnly>
  );
}
