import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { features } from "@/lib/app-features";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function HomeLayout() {
  const t = useT();
  return (
    <Stack screenOptions={headerOptions}>
      {/* Dark words over Home's white band (MESITA-6967), light over the Wallet's dark one. */}
      <Stack.Screen name="index" options={{ title: t(features.discoveryInBar ? "app.label.home" : "pay.mini.title"), headerShown: false, statusBarStyle: features.discoveryInBar ? "dark" : "light" }} />
    </Stack>
  );
}
