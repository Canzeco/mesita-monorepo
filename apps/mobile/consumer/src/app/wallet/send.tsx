import { useRouter } from "expo-router";

import { GiftPlacesScreen } from "@/features/pay/screens/gift-places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Gift Credits: the place the gift comes from (MESITA-7242). */
export default function Route() {
  const router = useRouter();
  return (
    <GiftPlacesScreen
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/wallet"))}
      onGift={(id) => router.push({ pathname: "/wallet/place/[id]/send", params: { id } })}
      onBuy={() => router.push({ pathname: "/pay/places", params: { door: "prepay" } })}
    />
  );
}
