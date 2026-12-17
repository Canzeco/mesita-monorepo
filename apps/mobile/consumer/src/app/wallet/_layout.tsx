import { Stack } from "expo-router";

import { taskHeaderOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

// The Wallet's own pages (MESITA-5428): a member's only (ROUTE_GROUPS).
export default function Layout() {
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="send" options={{ title: "Gift Credits", headerShown: false }} />
      <Stack.Screen name="place/[id]/index" options={{ title: "Credits", headerShown: false }} />
      <Stack.Screen name="place/[id]/send" options={{ title: "Send Gift" }} />
      <Stack.Screen name="place/[id]/buy" options={{ title: "Buy Credits" }} />
    </Stack>
  );
}
