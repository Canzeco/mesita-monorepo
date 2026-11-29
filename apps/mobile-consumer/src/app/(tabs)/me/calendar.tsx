import { Redirect } from "expo-router";

/** Calendar is a Bookings tab, not a page of its own (MESITA-5201); old
 *  links land on it. */
export default function Route() {
  return <Redirect href={{ pathname: "/bookings", params: { half: "calendar" } }} />;
}
