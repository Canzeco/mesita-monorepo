import { useLocalSearchParams } from "expo-router";

import { PastBidsScreen } from "@/features/business/screens/past-bids-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// ACTIVITY › BIDS, the live ones, the numbers and the past ones (MESITA-6782,
// MESITA-7738), behind the `bids` flag (the screen sends an off flag to the
// place's first page). `open`: the bid ticket to open; a second push for
// another bid opens its own.
export default function Route() {
  const { placeId, open } = useLocalSearchParams<{ placeId: string; open?: string }>();
  return <PastBidsScreen key={open ?? ""} placeId={placeId} openId={open} />;
}
