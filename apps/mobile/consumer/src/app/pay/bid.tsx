import { useLocalSearchParams, useRouter } from "expo-router";

import { BidScreen } from "@/features/pay/screens/bid-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Bid Credits (MESITA-6543): Send a bid, then the bid as it waits and ends. */
export default function Route() {
  const router = useRouter();
  // Send it again from a bid's ticket (MESITA-6770): its size and places.
  // From a place's Buy Credits page (MESITA-7775): that place, picked.
  const { again, placeId } = useLocalSearchParams<{ again?: string; placeId?: string }>();
  return (
    <BidScreen
      againId={typeof again === "string" ? again : undefined}
      placeId={typeof placeId === "string" && placeId ? placeId : undefined}
      onAddCard={() => router.push("/add-card")}
      onHow={() => router.push("/pay/bid-how")}
      onTicket={(id) => router.push({ pathname: "/tickets/bid", params: { id } })}
      // The bill at the place that accepted, as the bid's ticket opens it.
      onPayBill={(placeId) => router.push({ pathname: "/pay/code", params: { placeId } })}
      // No place accepted: Buy Credits' list of places.
      onBuy={() => router.push({ pathname: "/pay/places", params: { door: "prepay" } })}
    />
  );
}
