import { useRouter } from "expo-router";

import { DISCOVERY_IN_BAR } from "@/features/auth";
import { GiftPlacesScreen } from "@/features/pay/screens/gift-places-screen";
import { OwnPlacesScreen } from "@/features/pay/screens/own-places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Gift Credits: the place the gift comes from (MESITA-7242). */
export default function Route() {
  const router = useRouter();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/pay"));
  const gift = (id: string) => router.push({ pathname: "/wallet/place/[id]/send", params: { id } });
  if (!DISCOVERY_IN_BAR) return <OwnPlacesScreen door="gift" onBack={back} onPick={gift} onAdd={() => router.push("/scan")} />;
  return (
    <GiftPlacesScreen
      onBack={back}
      onGift={gift}
      onBuy={() => router.push({ pathname: "/pay/places", params: { door: "prepay" } })}
    />
  );
}
