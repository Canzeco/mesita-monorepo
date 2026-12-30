import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The guest's tables and each one's page. */
export default function Layout() {
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[id]" options={{ headerShown: false }} />
    </Stack>
  );
}
