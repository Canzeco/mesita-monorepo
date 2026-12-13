import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useGate, useSignInHref } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Anyone creates a place, with no account (MESITA-6761). Upgrade is a member's. */
export default function Layout() {
  const { member } = useGate();
  const signInHref = useSignInHref();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="[id]" options={{ headerShown: false }} />
      {/* The page says "Create a place" itself (MESITA-6827): the header keeps only Back. */}
      <Stack.Screen name="add" options={{ title: "" }} />
      {/* Back from paying to add a place (MESITA-6289). */}
      <Stack.Screen name="add-done" options={{ title: "Create a place" }} />
      <Stack.Protected guard={member} redirectTo={signInHref}>
        {/* Home's Upgrade your place (MESITA-6469): find it, then its claim. */}
        <Stack.Screen name="upgrade" options={{ title: "Upgrade your place" }} />
      </Stack.Protected>
    </Stack>
  );
}
