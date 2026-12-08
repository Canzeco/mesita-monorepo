import { useLocalSearchParams } from "expo-router";

import { ClaimScreen } from "@/features/business/screens/claim-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, added } = useLocalSearchParams<{ placeId: string; added?: string }>();
  return <ClaimScreen placeId={placeId} added={added === "1"} />;
}
