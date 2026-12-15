import { Stack } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Reserve's folder is a route of its own (MESITA-6689), so the root Stack's
 *  "reserve" screen exists: its modal and its members-only guard apply.
 *  The Reserve page draws its own top band. */
export default function ReserveLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
