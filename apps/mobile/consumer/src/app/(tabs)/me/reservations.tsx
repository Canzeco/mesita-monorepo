import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { ReservationsScreen, reservationsTab } from "@/features/settings/screens/reservations-screen";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Me › Reservations, its own page again (MESITA-6959); ?tab= opens one of its
 *  four (MESITA-7234). */
export default function Route() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  // MESITA-7700: Reservations off, the page is gone; back to Me.
  if (!useCapabilities().reservations) return <Redirect href="/me" />;
  return (
    <ReservationsScreen
      // A new ?tab link reaching the page already open starts it on that tab.
      key={tab ?? ""}
      initialTab={reservationsTab(tab)}
      onReservation={(id) => router.push({ pathname: "/reservations/[id]", params: { id } })}
      onFind={() => router.navigate("/")}
    />
  );
}
