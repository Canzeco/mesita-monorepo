import { Redirect, Stack } from "expo-router";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Pay tab: its one page. What it opens is above the tabs (app/pay). */
export default function PayLayout() {
  // MESITA-7700: Payments off, no Pay; an old link lands on Home.
  if (!useCapabilities().payments) return <Redirect href="/" />;
  // Light words over Pay's dark header (MESITA-8099).
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
