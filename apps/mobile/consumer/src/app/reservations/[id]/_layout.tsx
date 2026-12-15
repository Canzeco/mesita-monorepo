import { Stack } from "expo-router";

import { taskHeaderOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Layout() {
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="index" options={{ title: "Reservation", headerShown: false }} />
      <Stack.Screen name="reschedule" options={{ title: "Reschedule", headerShown: false }} />
    </Stack>
  );
}
