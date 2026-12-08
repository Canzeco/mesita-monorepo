import { useLocalSearchParams } from "expo-router";

import { AllScreen } from "@/features/business/screens/all-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <AllScreen placeId={placeId} />;
}
