import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";

import { useGate, useSignInHref } from "@/features/auth";
import { BID_HREF, legacyPayTarget } from "@/features/pay";
import { PayScreen } from "@/features/pay/screens/pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { member } = useGate();
  const signInHref = useSignInHref();
  // The web's /wallet?tab=prepay|pay (MESITA-5197): the list that tile opens.
  const { tab, gift, place, payment } = useLocalSearchParams<{ tab?: string; gift?: string; place?: string; payment?: string }>();
  // The old addresses (MESITA-6292, the web's legacy redirects): ?gift,
  // ?place, ?payment and a bill's ?tab open their screen over Pay, once.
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
      signedIn={member}
      initialDoor={tab === "prepay" || tab === "pay" ? tab : null}
      onSignIn={() => router.push(signInHref)}
      // Buy Credits lands on the place's Offers, the tapped voucher picked.
      onPlace={(id, voucher) => router.push({ pathname: "/place/[id]/offers", params: voucher ? { id, key: voucher } : { id } })}
      onCode={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onCard={(id) => router.push({ pathname: "/wallet/place/[id]", params: { id } })}
      onMethod={() => router.push("/me/card")}
      onTickets={() => router.push("/me/tickets")}
      onBid={() => router.push(BID_HREF)}
    />
  );
}
