import { useLocalSearchParams } from "expo-router";
import { ComingScreen } from "@/features/business/screens/coming-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <ComingScreen title="Claim your place" line={null} webPath={`/claim/${encodeURIComponent(placeId)}`} />;
}
