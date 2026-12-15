import { useLocalSearchParams } from "expo-router";

import { VisitsScreen } from "@/features/business/screens/visits-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, id, customer } = useLocalSearchParams<{ placeId: string; id?: string; customer?: string }>();
  return <VisitsScreen placeId={placeId} id={id} customer={customer} />;
}
