import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function PayLayout() {
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="code" options={{ title: "Pay" }} />
      <Stack.Screen name="receipt" options={{ title: "Receipt" }} />
      {/* A friend's gift link (MESITA-5387): the title Send Gift's web page uses. */}
      <Stack.Screen name="gift/[token]" options={{ title: "Credit from a friend" }} />
    </Stack>
  );
}
