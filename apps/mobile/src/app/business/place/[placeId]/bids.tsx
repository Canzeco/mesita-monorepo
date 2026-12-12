import { useLocalSearchParams } from "expo-router";

import { BidsScreen } from "@/features/business/screens/bids-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// BIDS, the live ones (MESITA-6544, 6782), behind the `bids` flag (the screen sends an
// off flag to the place's first page). `open`: the bid ticket to open.
export default function Route() {
  const { placeId, open } = useLocalSearchParams<{ placeId: string; open?: string }>();
  return <BidsScreen placeId={placeId} openId={open} />;
}
