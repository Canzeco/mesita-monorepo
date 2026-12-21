import { useLocalSearchParams } from "expo-router";

import { TeamScreen } from "@/features/business/screens/team-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <TeamScreen placeId={placeId} />;
}
