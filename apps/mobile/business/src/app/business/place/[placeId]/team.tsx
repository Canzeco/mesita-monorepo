import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { settingsHref } from "@/features/business";

export { RouteError as ErrorBoundary } from "@/features/auth";

// An old address, kept for old links (MESITA-7660): the team is Settings'
// first sub-page.
export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <Redirect href={settingsHref(placeId, "team") as Href} />;
}
