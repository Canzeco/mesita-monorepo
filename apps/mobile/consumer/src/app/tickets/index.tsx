import { useLocalSearchParams, useRouter } from "expo-router";

import { DISCOVERY_IN_BAR, useCapabilities } from "@/features/auth";
import { TicketsScreen, ticketsTab } from "@/features/settings/screens/tickets-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // MESITA-7724: Payments off, a payment's credits page is the place itself,
  // and an empty tab offers nothing.
  const { payments } = useCapabilities();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return (
    <TicketsScreen
      initialTab={ticketsTab(tab)}
      onVisit={(id) => router.push({ pathname: "/tickets/visit", params: { id } })}
      onReceipt={(id) => router.push({ pathname: "/tickets/receipt", params: { id } })}
      onPlace={(id) => router.push({ pathname: payments ? "/wallet/place/[id]" : "/place/[id]", params: { id } })}
      onGift={(id) => router.push({ pathname: "/tickets/gift", params: { id } })}
      onVoucher={(placeId, entry) => router.push({ pathname: "/tickets/credit", params: { placeId, entry } })}
      onBid={(id) => router.push({ pathname: "/tickets/bid", params: { id } })}
      onRefund={(id) => router.push({ pathname: "/tickets/refund", params: { id } })}
      onEmpty={(tab) => {
        if (tab === "gifts") router.push("/wallet/send");
        else if (tab === "bids") router.push("/pay/bid");
        else router.navigate(tab !== "vouchers" ? "/pay" : DISCOVERY_IN_BAR ? "/search" : "/buy");
      }}
    />
  );
}
