import { useLocalSearchParams, useRouter } from "expo-router";

import { BidTicketScreen } from "@/features/pay/screens/bid-ticket-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A bid's ticket (MESITA-6543), Tickets › Bids' row opened. */
export default function Route() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <BidTicketScreen
      bidId={typeof id === "string" ? id : ""}
      onBack={() => (router.canGoBack() ? router.back() : router.replace({ pathname: "/tickets", params: { tab: "bids" } }))}
      onReserve={(placeId) => router.push({ pathname: "/reserve/[placeId]", params: { placeId } })}
      onPayBill={(placeId) => router.push({ pathname: "/pay/code", params: { placeId } })}
      onBid={() => router.push("/pay/bid")}
      onAgain={(again) => router.push({ pathname: "/pay/bid", params: { again } })}
      onCards={() => router.push("/pay/methods")}
      onHelp={() => router.push("/me/contact")}
    />
  );
}
