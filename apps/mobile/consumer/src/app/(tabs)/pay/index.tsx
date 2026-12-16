import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";

import { BID_HREF, legacyPayTarget } from "@/features/pay";
import { PayScreen } from "@/features/pay/screens/pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { tab, gift, place, payment } = useLocalSearchParams<{ tab?: string; gift?: string; place?: string; payment?: string }>();
  // The old addresses (MESITA-6292, the web's legacy redirects): ?gift,
  // ?place, ?payment and ?tab open their screen over Pay, once.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const target = legacyPayTarget({ tab, gift, place, payment });
    const key = JSON.stringify({ tab, gift, place, payment });
    if (!target || handled.current === key) return;
    handled.current = key;
    router.setParams({ gift: undefined, place: undefined, payment: undefined, tab: undefined });
    router.push(target);
  }, [router, tab, gift, place, payment]);
  return (
    <PayScreen
      onList={(door) => router.push({ pathname: "/pay/places", params: { door } })}
      onCode={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onCard={(id) => router.push({ pathname: "/wallet/place/[id]", params: { id } })}
      onMethod={() => router.push("/pay/methods")}
      onTickets={() => router.push("/tickets")}
      onBid={() => router.push(BID_HREF)}
      onGift={() => router.push("/wallet/send")}
    />
  );
}
