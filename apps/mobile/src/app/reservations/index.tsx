import { Redirect } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Reservations live inside Tickets (MESITA-6795); old links land there. */
export default function Route() {
  return <Redirect href={{ pathname: "/me/tickets", params: { tab: "reservations" } }} />;
}
