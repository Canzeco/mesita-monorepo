import { useLocalSearchParams } from "expo-router";

import { SendGiftScreen } from "@/features/wallet/screens/send-gift-screen";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SendGiftScreen placeId={typeof id === "string" ? id : ""} />;
}
