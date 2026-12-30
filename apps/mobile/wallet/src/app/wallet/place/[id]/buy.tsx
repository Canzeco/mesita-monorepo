import { useLocalSearchParams } from "expo-router";

import { qtyParam } from "@/features/place";
import { BuyScreen } from "@/features/pay/screens/buy-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, voucher, qty, name } = useLocalSearchParams<{ id: string; voucher?: string; qty?: string; name?: string }>();
  return (
    <BuyScreen
      placeId={typeof id === "string" ? id : ""}
      voucher={typeof voucher === "string" ? voucher : ""}
      qty={qtyParam(qty)}
      name={typeof name === "string" ? name : ""}
    />
  );
}
