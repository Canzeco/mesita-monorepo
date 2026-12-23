import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { REWARDS_VIEWS, rewardsHref } from "@/features/business";
import { RewardsScreen } from "@/features/business/screens/rewards-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// Rewards' sub-pages (the web's /rewards/<view>, MESITA-7708): Card and QR.
// An unknown view opens Card.
export default function Route() {
  const { placeId, view } = useLocalSearchParams<{ placeId: string; view: string }>();
  const known = REWARDS_VIEWS.find((v) => v === view);
  if (!known) return <Redirect href={rewardsHref(placeId, "card") as Href} />;
  return <RewardsScreen placeId={placeId} view={known} />;
}
