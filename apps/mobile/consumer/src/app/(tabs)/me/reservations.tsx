import { useRouter } from "expo-router";

import { ReservationsScreen } from "@/features/settings/screens/reservations-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Me › Reservations, its own page again (MESITA-6959). */
export default function Route() {
  const router = useRouter();
  return (
    <ReservationsScreen
      onReservation={(id) => router.push({ pathname: "/reservations/[id]", params: { id } })}
      onFind={() => router.navigate("/")}
    />
  );
}
