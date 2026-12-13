import { useLocalSearchParams } from "expo-router";

import { ClaimScreen } from "@/features/business/screens/claim-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, added, flow } = useLocalSearchParams<{ placeId: string; added?: string; flow?: string }>();
  return <ClaimScreen placeId={placeId} added={added === "1"} flowId={typeof flow === "string" && flow ? flow : null} />;
}
