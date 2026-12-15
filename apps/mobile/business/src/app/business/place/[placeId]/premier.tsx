import { useLocalSearchParams } from "expo-router";

import { PremierScreen } from "@/features/business/screens/premier-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <PremierScreen placeId={placeId} />;
}
