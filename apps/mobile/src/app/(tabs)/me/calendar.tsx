import { Redirect } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Calendar is a Bookings tab, not a page of its own (MESITA-5201); old
 *  links land on it. */
export default function Route() {
  return <Redirect href={{ pathname: "/me/bookings", params: { half: "calendar" } }} />;
}
