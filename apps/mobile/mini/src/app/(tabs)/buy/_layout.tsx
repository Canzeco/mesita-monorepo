import { Redirect, Stack } from "expo-router";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Buy tab: its one page. What it opens is above the tabs (app/place). */
export default function BuyLayout() {
  // MESITA-7700: Payments off, no Buy; an old link lands on the Wallet.
  if (!useCapabilities().payments) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
