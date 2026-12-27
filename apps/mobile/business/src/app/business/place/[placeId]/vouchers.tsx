import { useLocalSearchParams } from "expo-router";

import { VouchersScreen } from "@/features/business/screens/vouchers-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, id, customer, open } = useLocalSearchParams<{ placeId: string; id?: string; customer?: string; open?: string }>();
  return <VouchersScreen placeId={placeId} id={id} customer={customer} open={open} />;
}
