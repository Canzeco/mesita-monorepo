import { useLocalSearchParams, useRouter } from "expo-router";

import { TicketsScreen, ticketsTab } from "@/features/settings/screens/tickets-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return (
    <TicketsScreen
      initialTab={ticketsTab(tab)}
      onVisit={(id) => router.push({ pathname: "/me/visit", params: { id } })}
      onReceipt={(id) => router.push({ pathname: "/pay/receipt", params: { id } })}
      onPlace={(id) => router.push({ pathname: "/wallet/place/[id]", params: { id } })}
      onGift={(id) => router.push({ pathname: "/me/gift", params: { id } })}
      onVoucher={(placeId, entry) => router.push({ pathname: "/me/credit", params: { placeId, entry } })}
      onBid={(id) => router.push({ pathname: "/me/bid", params: { id } })}
      onReservation={(id) => router.push({ pathname: "/reservations/[id]", params: { id } })}
      onEmpty={(tab) => {
        if (tab === "gifts") router.push("/wallet/send");
        else if (tab === "bids") router.push("/pay/bid");
        else if (tab === "reservations") router.navigate("/");
        else router.push(tab === "vouchers" ? "/search" : "/pay");
      }}
    />
  );
}
