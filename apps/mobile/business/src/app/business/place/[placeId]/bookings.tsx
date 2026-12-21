import { useLocalSearchParams } from "expo-router";

import { BookingsScreen } from "@/features/business/screens/bookings-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <BookingsScreen placeId={placeId} />;
}
