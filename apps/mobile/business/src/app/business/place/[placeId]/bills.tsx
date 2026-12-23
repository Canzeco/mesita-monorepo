import { useLocalSearchParams } from "expo-router";

import { BillsScreen } from "@/features/business/screens/bills-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, id, customer } = useLocalSearchParams<{ placeId: string; id?: string; customer?: string }>();
  return <BillsScreen placeId={placeId} id={id} customer={customer} />;
}
