import { useLocalSearchParams } from "expo-router";

import { PayoutsScreen } from "@/features/business/screens/payouts-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <PayoutsScreen placeId={placeId} />;
}
