import { useRouter } from "expo-router";

import { BidHowScreen } from "@/features/pay/screens/bid-how-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** How bids work (MESITA-6779), from Bid Credits. */
export default function Route() {
  const router = useRouter();
  return <BidHowScreen onDone={() => (router.canGoBack() ? router.back() : router.replace("/pay/bid"))} />;
}
