import { Redirect, useLocalSearchParams } from "expo-router";

import { usePlaceBids } from "@/features/pay";
import { LoyaltyCardScreen } from "@/features/wallet/screens/loyalty-card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, gift } = useLocalSearchParams<{ id: string; gift?: string }>();
  const placeId = typeof id === "string" ? id : "";
  const bids = usePlaceBids(placeId);
  // An old `?gift=1` link opened the send sheet here; Send Gift is its own
  // page, so the address forwards there in one hop (MESITA-6292, the web's
  // WalletPlaceScreen, MESITA-4096).
  if (gift === "1" && placeId) return <Redirect href={{ pathname: "/wallet/place/[id]/send", params: { id: placeId } }} />;
  return <LoyaltyCardScreen placeId={placeId} bids={bids} />;
}
