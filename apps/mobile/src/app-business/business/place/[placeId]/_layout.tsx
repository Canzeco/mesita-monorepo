import { Stack, useLocalSearchParams } from "expo-router";

import { PlaceFrame } from "@/features/business/screens/place-frame";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** One place's pages: siblings, so a menu row replaces the page. */
export default function Layout() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return (
    <PlaceFrame placeId={placeId}>
      <Stack screenOptions={{ headerShown: false, animation: "none" }} />
    </PlaceFrame>
  );
}
