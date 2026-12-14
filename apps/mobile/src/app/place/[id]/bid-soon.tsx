import { useLocalSearchParams, useRouter } from "expo-router";

import { BidSoonScreen } from "@/features/pay/screens/bid-soon-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A place's Bid Credits while bids are off (MESITA-6839): its own page,
 *  pushed like Buy Credits, never a sheet (Pato, 2026-12-14, MESITA-6959).
 *  Got it returns to the place. */
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const placeId = typeof id === "string" ? id : "";
  return (
    <BidSoonScreen
      onDone={() => (router.canGoBack() ? router.back() : router.replace({ pathname: "/place/[id]", params: { id: placeId } }))}
    />
  );
}
