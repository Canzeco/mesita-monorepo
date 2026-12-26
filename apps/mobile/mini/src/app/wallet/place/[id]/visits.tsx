import { useLocalSearchParams, useRouter } from "expo-router";

import { VisitsCardScreen } from "@/features/wallet/screens/visits-card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <VisitsCardScreen placeId={typeof id === "string" ? id : ""} onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />;
}
