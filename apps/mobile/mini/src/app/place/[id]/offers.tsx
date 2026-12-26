import { Redirect, useLocalSearchParams } from "expo-router";

import { useCapabilities } from "@/features/auth";
import { OffersScreen } from "@/features/place/screens/offers-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, key } = useLocalSearchParams<{ id: string; key?: string }>();
  const placeId = typeof id === "string" ? id : "";
  // Payments off, no Buy Credits; the card itself.
  if (!useCapabilities().payments) return <Redirect href={{ pathname: "/wallet/place/[id]", params: { id: placeId } }} />;
  return <OffersScreen id={placeId} offerKey={typeof key === "string" ? key : ""} takesBids={false} />;
}
