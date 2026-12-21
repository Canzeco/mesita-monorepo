import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { placeHref } from "@/features/business";

export { RouteError as ErrorBoundary } from "@/features/auth";

// No General since the web's MESITA-7443: Team is its own page (MESITA-7554),
// and this address, kept for old links, opens it.
export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <Redirect href={placeHref(placeId, "team") as Href} />;
}
