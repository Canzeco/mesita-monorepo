import { useLocalSearchParams } from "expo-router";

import { AdvancesScreen } from "@/features/business/screens/advances-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <AdvancesScreen placeId={placeId} />;
}
