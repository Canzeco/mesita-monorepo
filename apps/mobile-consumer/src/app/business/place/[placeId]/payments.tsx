import { useLocalSearchParams } from "expo-router";

import { PaymentsScreen } from "@/features/business/screens/payments-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <PaymentsScreen placeId={placeId} />;
}
