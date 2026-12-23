import { useLocalSearchParams } from "expo-router";

import { RewardEventsScreen } from "@/features/business/screens/reward-events-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <RewardEventsScreen placeId={placeId} />;
}
