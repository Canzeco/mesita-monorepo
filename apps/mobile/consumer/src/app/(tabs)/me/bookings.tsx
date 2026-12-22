import { Redirect, useLocalSearchParams } from "expo-router";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Bookings is gone (MESITA-6795): its reservations live on Me › Reservations
 *  (MESITA-6959) and its calendars in Integrations. Old links land on the right one. */
export default function Route() {
  const { half } = useLocalSearchParams<{ half?: string }>();
  // MESITA-7700: Reservations off, neither page is there; back to Me.
  if (!useCapabilities().reservations) return <Redirect href="/me" />;
  return <Redirect href={half === "calendar" ? "/me/integrations" : "/me/reservations"} />;
}
