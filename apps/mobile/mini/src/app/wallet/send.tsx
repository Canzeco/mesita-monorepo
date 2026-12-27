import { useRouter } from "expo-router";

import { OwnPlacesScreen } from "@/features/pay/screens/own-places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Gift Credits: the guest's own place the gift comes from. */
export default function Route() {
  const router = useRouter();
  return (
    <OwnPlacesScreen
      door="gift"
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/pay"))}
      onPick={(id) => router.push({ pathname: "/wallet/place/[id]/send", params: { id } })}
      onAdd={() => router.push("/scan")}
    />
  );
}
