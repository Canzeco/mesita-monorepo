import { useLocalSearchParams } from "expo-router";

import { PastBidsScreen } from "@/features/business/screens/past-bids-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// PERFORMANCE › BIDS, the past ones and the numbers (MESITA-6782), behind the `bids` flag (the screen sends an
// off flag to the place's first page). `open`: the bid ticket to open.
export default function Route() {
  const { placeId, open } = useLocalSearchParams<{ placeId: string; open?: string }>();
  return <PastBidsScreen placeId={placeId} openId={open} />;
}
