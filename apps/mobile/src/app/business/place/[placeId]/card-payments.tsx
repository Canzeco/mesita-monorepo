import { useLocalSearchParams } from "expo-router";

import { CardPaymentsScreen } from "@/features/business/screens/card-payments-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, id, customer } = useLocalSearchParams<{ placeId: string; id?: string; customer?: string }>();
  return <CardPaymentsScreen placeId={placeId} id={id} customer={customer} />;
}
