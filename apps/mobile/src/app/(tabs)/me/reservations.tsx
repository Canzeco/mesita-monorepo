import { Redirect } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The list moved to the Bookings tab (MESITA-5057); old links land there. */
export default function Route() {
  return <Redirect href="/me/bookings" />;
}
