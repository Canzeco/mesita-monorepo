import { useLocalSearchParams } from "expo-router";

import { ViewsScreen } from "@/features/business/screens/views-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, customer } = useLocalSearchParams<{ placeId: string; customer?: string }>();
  return <ViewsScreen list="views" placeId={placeId} customer={customer} />;
}
