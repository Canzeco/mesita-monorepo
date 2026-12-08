import { useLocalSearchParams } from "expo-router";

import { ProfileScreen } from "@/features/business/screens/profile-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <ProfileScreen placeId={placeId} />;
}
