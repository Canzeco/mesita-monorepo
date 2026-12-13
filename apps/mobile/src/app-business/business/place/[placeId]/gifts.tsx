import { useLocalSearchParams } from "expo-router";

import { GiftsScreen } from "@/features/business/screens/gifts-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId, id, customer } = useLocalSearchParams<{ placeId: string; id?: string; customer?: string }>();
  return <GiftsScreen placeId={placeId} id={id} customer={customer} />;
}
