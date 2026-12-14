import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A place, Create a place and Find your place: a member's, like the whole app. */
export default function Layout() {
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="[id]" options={{ headerShown: false }} />
      {/* The page says "Create a place" itself (MESITA-6827): the header keeps only Back. */}
      <Stack.Screen name="add" options={{ title: "" }} />
      {/* Back from paying to add a place (MESITA-6289). */}
      <Stack.Screen name="add-done" options={{ title: "Create a place" }} />
      {/* Home's Upgrade your place (MESITA-6469): find it, then its claim. */}
      <Stack.Screen name="upgrade" options={{ title: "Upgrade your place" }} />
    </Stack>
  );
}
