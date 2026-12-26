import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { settingsHref } from "@/features/business";

export { RouteError as ErrorBoundary } from "@/features/auth";

// General's old address, kept for old links (MESITA-7660): it opens Settings,
// whose first sub-page is Team.
export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <Redirect href={settingsHref(placeId, "team") as Href} />;
}
