import { useLocalSearchParams } from "expo-router";

import { ViewsScreen } from "@/features/business/screens/views-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <ViewsScreen list="likes" placeId={placeId} />;
}
