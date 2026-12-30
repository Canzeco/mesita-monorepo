import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { PlacesScreen } from "@/features/pay/screens/places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Buy Credits' list of every place, `?door=prepay`. Pay Bill's list is the Pay
 *  tab (MESITA-8174): any other door, from an old link, opens it. */
export default function Route() {
  const router = useRouter();
  const { door } = useLocalSearchParams<{ door?: string }>();
  if (door !== "prepay") return <Redirect href="/pay" />;
  return (
    <PlacesScreen
      door="prepay"
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/pay"))}
      // The place's Offers, the tapped voucher picked.
      onPick={(id, voucher) => router.push({ pathname: "/place/[id]/offers", params: { id, key: voucher } })}
      onPay={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onMethod={() => router.push("/pay/methods")}
      onBuy={() => undefined}
    />
  );
}
