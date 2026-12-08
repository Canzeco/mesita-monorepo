import { useLocalSearchParams } from "expo-router";

import { AdminScreen } from "@/features/business/screens/admin-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <AdminScreen placeId={placeId} />;
}
