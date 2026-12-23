import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { placeHref } from "@/features/business";

export { RouteError as ErrorBoundary } from "@/features/auth";

// The live bids' old address: they are on top of Activity › Bids (MESITA-7738).
// A team's bid push still opens it, because an older build of this app answers
// a live bid only here. `open`: the bid ticket to open.
export default function Route() {
  const { placeId, open } = useLocalSearchParams<{ placeId: string; open?: string }>();
  return <Redirect href={`${placeHref(placeId, "past-bids")}${open ? `?open=${encodeURIComponent(open)}` : ""}` as Href} />;
}
