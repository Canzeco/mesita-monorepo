import { Redirect, useLocalSearchParams } from "expo-router";

import { useCapabilities } from "@/features/auth";
import { useOpenBillPlace } from "@/features/pay";
import { PlaceCardScreen } from "@/features/wallet/screens/place-card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, gift } = useLocalSearchParams<{ id: string; gift?: string }>();
  const placeId = typeof id === "string" ? id : "";
  const billPlaceId = useOpenBillPlace(useCapabilities().payments);
  // An old `?gift=1` link opened the send sheet here; Send Gift is its own
  // page, so the address forwards there in one hop (MESITA-6292,
  // MESITA-4096).
  if (gift === "1" && placeId) return <Redirect href={{ pathname: "/wallet/place/[id]/send", params: { id: placeId } }} />;
  // A place's card in Mesita Wallet (MESITA-8095): pushed from the Wallet, it slides in
  // from the right as the root stack's pages do.
  return <PlaceCardScreen placeId={placeId} billPlaceId={billPlaceId} />;
}
