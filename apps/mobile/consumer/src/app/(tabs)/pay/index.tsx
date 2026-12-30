import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";

import { legacyPayTarget } from "@/features/pay";
import { PayScreen } from "@/features/pay/screens/pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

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
    <PayScreen
      onList={(door) => router.push({ pathname: "/pay/places", params: { door } })}
      onCode={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onCard={(id) => router.push({ pathname: "/wallet/place/[id]", params: { id } })}
      // A browser has no camera page for it: the phone alone scans (MESITA-8153).
      onScan={Platform.OS === "web" ? undefined : () => router.push("/scan")}
      onMethod={() => router.push("/pay/methods")}
      onBid={() => router.push("/pay/bid")}
    />
  );
}
