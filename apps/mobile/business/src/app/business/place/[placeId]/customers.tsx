import { useLocalSearchParams } from "expo-router";

import { CustomersScreen } from "@/features/business/screens/customers-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, id } = useLocalSearchParams<{ placeId: string; id?: string }>();
  return <CustomersScreen placeId={placeId} customerId={id} />;
}
