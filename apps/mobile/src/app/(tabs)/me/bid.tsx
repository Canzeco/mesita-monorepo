import { useLocalSearchParams, useRouter } from "expo-router";

import { BidTicketScreen } from "@/features/pay/screens/bid-ticket-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A bid's ticket (MESITA-6543), Tickets › Bids' row opened. */
export default function Route() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <BidTicketScreen bidId={typeof id === "string" ? id : ""} onReserve={(placeId) => router.push({ pathname: "/reserve/[placeId]", params: { placeId } })} onAgain={(again) => router.push({ pathname: "/pay/bid", params: { again } })} />;
}
