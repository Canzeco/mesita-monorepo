import { useRouter } from "expo-router";

import { OwnPlacesScreen } from "@/features/pay/screens/own-places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Buy tab (MESITA-8094): Buy Credits at one of the guest's own places. */
export default function Route() {
  const router = useRouter();
  return (
    <OwnPlacesScreen
      door="prepay"
      onPick={(id) => router.push({ pathname: "/place/[id]/offers", params: { id } })}
      onAdd={() => router.push("/scan")}
      onMethod={() => router.push("/pay/methods")}
      onBid={() => router.push("/pay/bid")}
    />
  );
}
