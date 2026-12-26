import { Redirect, Stack } from "expo-router";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Reserve's folder is a route of its own (MESITA-6689), so the root Stack's
 *  "reserve" screen exists and its members-only guard applies.
 *  The Reserve page draws its own top band. */
export default function ReserveLayout() {
  // MESITA-7700: Reservations off, Reserve does not open.
  if (!useCapabilities().reservations) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
