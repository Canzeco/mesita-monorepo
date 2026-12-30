import { Stack } from "expo-router";

import { taskHeaderOptions } from "@/components/header";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Layout() {
  const t = useT();
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="index" options={{ title: t("bookings.label.reservation"), headerShown: false }} />
      <Stack.Screen name="reschedule" options={{ title: t("bookings.label.reschedule"), headerShown: false }} />
    </Stack>
  );
}
