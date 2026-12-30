import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";

import { legacyPayTarget } from "@/features/pay";
import { PlacesScreen } from "@/features/pay/screens/places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** THE PAY TAB (MESITA-8174): Pay Bill's list of every place. The guest's cards
 *  are the Wallet tab; Buy Credits opens from the green tip. */
export default function Route() {
  const router = useRouter();
  const { tab, gift, place, payment } = useLocalSearchParams<{ tab?: string; gift?: string; place?: string; payment?: string }>();
  // The old addresses (MESITA-6292): ?gift, ?place, ?payment and ?tab open
  // their screen over Pay, once.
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
    <PlacesScreen
      door="pay"
      onPick={(id, voucher) => router.push({ pathname: "/place/[id]/offers", params: { id, key: voucher } })}
      onPay={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onBuy={() => router.push({ pathname: "/pay/places", params: { door: "prepay" } })}
      onMethod={() => router.push("/pay/methods")}
      onBid={() => router.push("/pay/bid")}
    />
  );
}
