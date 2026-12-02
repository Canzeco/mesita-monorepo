import { useLocalSearchParams } from "expo-router";

import { LoyaltyCardScreen } from "@/features/wallet/screens/loyalty-card-screen";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <LoyaltyCardScreen placeId={typeof id === "string" ? id : ""} />;
}
