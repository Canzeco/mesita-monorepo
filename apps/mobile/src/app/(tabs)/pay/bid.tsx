import { useRouter } from "expo-router";

import { BidScreen } from "@/features/pay/screens/bid-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Bid Credits (MESITA-6543): Send a bid, then the bid as it lives. */
export default function Route() {
  const router = useRouter();
  return <BidScreen onAddCard={() => router.push("/pay/add-card")} onHow={() => router.push("/pay/bid-how")} onTicket={(id) => router.push({ pathname: "/me/bid", params: { id } })} />;
}
