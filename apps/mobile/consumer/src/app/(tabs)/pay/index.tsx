import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";

import { DISCOVERY_IN_BAR } from "@/features/auth";
import { legacyPayTarget } from "@/features/pay";
import { OwnPlacesScreen } from "@/features/pay/screens/own-places-screen";
import { PayScreen } from "@/features/pay/screens/pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { tab, gift, place, payment } = useLocalSearchParams<{ tab?: string; gift?: string; place?: string; payment?: string }>();
  // The old addresses (MESITA-6292): ?gift, ?place, ?payment and ?tab open
  // their screen over Pay, once. The three-tile page's ?tab=prepay is the Buy
  // tab now and ?tab=pay is this page (MESITA-8122).
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const list = !DISCOVERY_IN_BAR && (tab === "prepay" || tab === "pay");
    const target = list ? null : legacyPayTarget({ tab, gift, place, payment });
    const key = JSON.stringify({ tab, gift, place, payment });
    if ((!target && !list) || handled.current === key) return;
    handled.current = key;
    router.setParams({ gift: undefined, place: undefined, payment: undefined, tab: undefined });
    if (list && tab === "prepay") router.navigate("/buy");
    else if (target) router.push(target);
  }, [router, tab, gift, place, payment]);
  // Pay Bill at one of the guest's own places; the page with the two tiles and
  // the cards is the Pay of a bar with Discovery in it.
  if (!DISCOVERY_IN_BAR) {
    return (
      <OwnPlacesScreen
        door="pay"
        onPick={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
        onAdd={() => router.push("/scan")}
        onBuy={() => router.navigate("/buy")}
        onMethod={() => router.push("/pay/methods")}
        onBid={() => router.push("/pay/bid")}
      />
    );
  }
  return (
    <PayScreen
      onList={(door) => router.push({ pathname: "/pay/places", params: { door } })}
      onCode={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onCard={(id) => router.push({ pathname: "/wallet/place/[id]", params: { id } })}
      onMethod={() => router.push("/pay/methods")}
      onBid={() => router.push("/pay/bid")}
    />
  );
}
