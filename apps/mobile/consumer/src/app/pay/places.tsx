import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { DISCOVERY_IN_BAR } from "@/features/auth";
import { PlacesScreen } from "@/features/pay/screens/places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Pay Bill's and Buy Credits' list of every place, by `?door=pay|prepay`: a
 *  bar with Discovery in it. Else the two are the Pay and Buy tabs, and an old
 *  link lands there (MESITA-8122). */
export default function Route() {
  const router = useRouter();
  const { door } = useLocalSearchParams<{ door?: string }>();
  if (!DISCOVERY_IN_BAR) return <Redirect href={door === "prepay" ? "/buy" : "/pay"} />;
  return (
    <PlacesScreen
      door={door === "prepay" ? "prepay" : "pay"}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/pay"))}
      // Buy Credits lands on the place's Offers, the tapped voucher picked.
      onPick={(id, voucher) => router.push({ pathname: "/place/[id]/offers", params: { id, key: voucher } })}
      // The bill takes the list's place: Back from it returns to Pay.
      onPay={(id) => router.replace({ pathname: "/pay/code", params: { placeId: id } })}
      onMethod={() => router.push("/pay/methods")}
      onBuy={() => router.push({ pathname: "/pay/places", params: { door: "prepay" } })}
    />
  );
}
