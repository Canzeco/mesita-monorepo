import { Stack } from "expo-router";

import { taskHeaderOptions } from "@/components/header";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

// The Wallet's own pages (MESITA-5428): a member's only (ROUTE_GROUPS).
export default function Layout() {
  const t = useT();
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="send" options={{ title: t("pay.label.giftCredits"), headerShown: false }} />
      <Stack.Screen name="place/[id]/index" options={{ title: t("app.label.credits"), headerShown: false, statusBarStyle: "light" }} />
      <Stack.Screen name="place/[id]/send" options={{ title: t("pay.label.sendGift") }} />
      <Stack.Screen name="place/[id]/buy" options={{ title: t("app.label.buyCredits") }} />
    </Stack>
  );
}
