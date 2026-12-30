import { Redirect, useLocalSearchParams } from "expo-router";

import { useCapabilities } from "@/features/auth";
import { OffersScreen } from "@/features/place/screens/offers-screen";
import { OwnPlaceOnly } from "@/features/wallet";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, key } = useLocalSearchParams<{ id: string; key?: string }>();
  const placeId = typeof id === "string" ? id : "";
  // Payments off, no Buy Credits; the card itself.
  if (!useCapabilities().payments) return <Redirect href={{ pathname: "/wallet/place/[id]", params: { id: placeId } }} />;
  // Buy Credits only at one of the guest's own places (MESITA-8079).
  return (
    <OwnPlaceOnly placeId={placeId}>
      <OffersScreen id={placeId} offerKey={typeof key === "string" ? key : ""} takesBids={false} />
    </OwnPlaceOnly>
  );
}
