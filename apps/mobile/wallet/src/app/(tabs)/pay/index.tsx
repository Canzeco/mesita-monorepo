import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";

import { legacyPayTarget } from "@/features/pay";
import { OwnPlacesScreen } from "@/features/pay/screens/own-places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** THE PAY TAB (MESITA-8094): Pay Bill at one of the guest's own places. A
 *  place opens its QR, a page above the tabs (app/pay/code). */
export default function Route() {
  const router = useRouter();
  const { tab, gift, place, payment } = useLocalSearchParams<{ tab?: string; gift?: string; place?: string; payment?: string }>();
  // THE OLD ADDRESSES (MESITA-6292), forwarded here and not in legacyPayTarget,
  // which is Mesita's too: the three-tile page's ?tab=prepay is the Buy tab
  // and ?tab=pay is this page; ?gift, ?place, ?payment and a bill's ?tab open
  // their screen over Pay, once.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const list = tab === "prepay" || tab === "pay";
    const target = list ? null : legacyPayTarget({ tab, gift, place, payment });
    const key = JSON.stringify({ tab, gift, place, payment });
    if ((!target && !list) || handled.current === key) return;
    handled.current = key;
    router.setParams({ gift: undefined, place: undefined, payment: undefined, tab: undefined });
    if (tab === "prepay") router.navigate("/buy");
    else if (target) router.push(target);
  }, [router, tab, gift, place, payment]);
  return (
    <OwnPlacesScreen
      door="pay"
      onPick={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onAdd={() => router.push("/scan")}
      onBuy={() => router.navigate("/buy")}
      onMethod={() => router.push("/pay/methods")}
    />
  );
}
