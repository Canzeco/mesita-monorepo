import { Redirect, Stack } from "expo-router";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Pay tab: its one page, under Mesita Wallet's dark header. What it opens is above the tabs (app/pay). */
export default function PayLayout() {
  // MESITA-7700: Payments off, no Pay; an old link lands on the Wallet.
  if (!useCapabilities().payments) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
