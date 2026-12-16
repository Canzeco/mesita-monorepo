import { useLocalSearchParams, useRouter } from "expo-router";

import { BidScreen } from "@/features/pay/screens/bid-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Bid Credits (MESITA-6543): Send a bid, then the bid as it lives. */
export default function Route() {
  const router = useRouter();
  // Send it again from a bid's ticket (MESITA-6770): its amount and places.
  const { again } = useLocalSearchParams<{ again?: string }>();
  return <BidScreen againId={typeof again === "string" ? again : undefined} onAddCard={() => router.push("/pay/add-card")} onHow={() => router.push("/pay/bid-how")} onTicket={(id) => router.push({ pathname: "/tickets/bid", params: { id } })} />;
}
