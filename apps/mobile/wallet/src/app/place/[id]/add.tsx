import { useLocalSearchParams, useRouter } from "expo-router";

import { usePlaceName } from "@/features/auth";
import { AddCardLinkScreen } from "@/features/wallet/screens/add-card-link-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** rewards.mesita.ai/<place id>, opened in the app. */
export default function Route() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const placeId = typeof id === "string" ? id : "";
  return (
    <AddCardLinkScreen
      placeId={placeId}
      name={usePlaceName(placeId)}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onAdded={(added) => router.replace({ pathname: "/wallet/place/[id]", params: { id: added } })}
      onProfile={() => router.push("/me/profile")}
    />
  );
}
