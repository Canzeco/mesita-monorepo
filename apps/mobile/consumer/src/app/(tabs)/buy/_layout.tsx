import { Redirect, Stack } from "expo-router";

import { useCapabilities } from "@/features/auth";
import { features } from "@/lib/app-features";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Buy tab: its one page. What it opens is above the tabs (app/place). */
export default function BuyLayout() {
  const { payments } = useCapabilities();
  // Discovery in the bar has no Buy tab: Pay's own list (lib/app-features.ts).
  if (features.discoveryInBar) return <Redirect href="/pay/places?door=prepay" />;
  // MESITA-7700: Payments off, no Buy; an old link lands on the Wallet.
  if (!payments) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
