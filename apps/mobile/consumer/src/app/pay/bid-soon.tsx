import { useRouter } from "expo-router";

import { BidSoonScreen } from "@/features/pay/screens/bid-soon-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Bid Credits is coming soon (MESITA-6839), from every Bid Credits tap. */
export default function Route() {
  const router = useRouter();
  return <BidSoonScreen onDone={() => (router.canGoBack() ? router.back() : router.replace("/pay"))} />;
}
