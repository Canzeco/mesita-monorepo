import { useLocalSearchParams } from "expo-router";

import { PlaceHome } from "@/features/business/screens/place-frame";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <PlaceHome placeId={placeId} />;
}
