import { useLocalSearchParams } from "expo-router";

import { VouchersScreen } from "@/features/business/screens/vouchers-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, id, customer } = useLocalSearchParams<{ placeId: string; id?: string; customer?: string }>();
  return <VouchersScreen placeId={placeId} id={id} customer={customer} />;
}
