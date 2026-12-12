import { Redirect, useLocalSearchParams } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Bookings is gone (MESITA-6795): its reservations live inside Tickets and
 *  its calendars in Integrations. Old links land on the right one. */
export default function Route() {
  const { half } = useLocalSearchParams<{ half?: string }>();
  return <Redirect href={half === "calendar" ? "/me/integrations" : { pathname: "/me/tickets", params: { tab: "reservations" } }} />;
}
