import { Redirect, Stack } from "expo-router";

import { taskHeaderOptions } from "@/components/header";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

// The Wallet's own pages (MESITA-5428): a member's only (ROUTE_GROUPS).
export default function Layout() {
  const t = useT();
  // MESITA-7700: Payments off, no credits page opens.
  if (!useCapabilities().payments) return <Redirect href="/" />;
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="send" options={{ title: t("pay.label.giftCredits"), headerShown: false }} />
      <Stack.Screen name="place/[id]/index" options={{ title: t("app.label.credits"), headerShown: false }} />
      <Stack.Screen name="place/[id]/send" options={{ title: t("pay.label.sendGift") }} />
      <Stack.Screen name="place/[id]/buy" options={{ title: t("app.label.buyCredits") }} />
    </Stack>
  );
}
