import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useGate, useSignInHref } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Adding a place is a member's (MESITA-5511, the web's /search/add). */
export default function Layout() {
  const { member } = useGate();
  const signInHref = useSignInHref();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="[id]" options={{ headerShown: false }} />
      <Stack.Protected guard={member} redirectTo={signInHref}>
        <Stack.Screen name="add" options={{ title: "Create a place" }} />
        {/* Back from paying to add a place (MESITA-6289). */}
        <Stack.Screen name="add-done" options={{ title: "Create a place" }} />
        {/* Home's Upgrade your place (MESITA-6469): find it, then its claim. */}
        <Stack.Screen name="upgrade" options={{ title: "Upgrade your place" }} />
      </Stack.Protected>
    </Stack>
  );
}
