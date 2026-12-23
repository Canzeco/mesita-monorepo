import { useLocalSearchParams } from "expo-router";

import { RewardsScreen } from "@/features/business/screens/rewards-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// Rewards with no sub-page named (the web's /rewards, MESITA-7708): Card.
export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <RewardsScreen placeId={placeId} view="card" />;
}
