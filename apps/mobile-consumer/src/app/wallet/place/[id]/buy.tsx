import { useLocalSearchParams } from "expo-router";

import { BuyScreen } from "@/features/pay/screens/buy-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, voucher, name } = useLocalSearchParams<{ id: string; voucher?: string; name?: string }>();
  return (
    <BuyScreen
      placeId={typeof id === "string" ? id : ""}
      voucher={typeof voucher === "string" ? voucher : ""}
      name={typeof name === "string" ? name : ""}
    />
  );
}
