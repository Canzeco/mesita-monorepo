import { Redirect, Stack } from "expo-router";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Wallet tab: its one page. What it opens is above the tabs (app/wallet). */
export default function WalletTabLayout() {
  // MESITA-7700: Payments off, no Wallet; an old link lands on Guide.
  if (!useCapabilities().payments) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
