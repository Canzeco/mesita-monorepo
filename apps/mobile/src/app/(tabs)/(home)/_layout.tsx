import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function HomeLayout() {
  return (
    <Stack screenOptions={headerOptions}>
      {/* Light status bar over Home's dark header row (MESITA-6503). */}
      <Stack.Screen name="index" options={{ title: "Home", headerShown: false, statusBarStyle: "light" }} />
    </Stack>
  );
}
