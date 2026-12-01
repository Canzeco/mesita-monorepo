import { useLocalSearchParams } from "expo-router";

import { GiftClaimScreen } from "@/features/pay/screens/gift-claim-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  return <GiftClaimScreen token={typeof token === "string" ? token : ""} />;
}
