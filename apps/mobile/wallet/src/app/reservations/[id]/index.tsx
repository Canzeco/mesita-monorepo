import { useLocalSearchParams, useRouter } from "expo-router";

import { useOpensPlace } from "@/features/wallet";
import { ReservationScreen } from "@/features/reservations/screens/reservation-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const opensPlace = useOpensPlace();
  const reservationId = typeof id === "string" ? id : "";
  return (
    <ReservationScreen
      id={reservationId}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/me/reservations"))}
      onReschedule={() => router.push({ pathname: "/reservations/[id]/reschedule", params: { id: reservationId } })}
      opensPlace={opensPlace}
      onPlace={(placeId) => router.push({ pathname: "/wallet/place/[id]", params: { id: placeId } })}
      onBookAgain={(placeId) => router.push({ pathname: "/reserve/[placeId]", params: { placeId } })}
      onCalendars={() => router.push("/me/integrations")}
    />
  );
}
