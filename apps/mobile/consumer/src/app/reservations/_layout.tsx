import { Redirect, Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Layout() {
  // MESITA-7700: Reservations off, no reservation opens.
  if (!useCapabilities().reservations) return <Redirect href="/" />;
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[id]" options={{ headerShown: false }} />
    </Stack>
  );
}
