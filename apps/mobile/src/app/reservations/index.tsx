import { Redirect } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The reservations list is Me › Reservations (MESITA-6959); old links land there. */
export default function Route() {
  return <Redirect href="/me/reservations" />;
}
