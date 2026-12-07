import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useGate, useSignInHref } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A place, its menu and its contact are open to everyone; Offers is a
 *  member's (MESITA-5511, the web's OPEN_ROUTES). */
export default function Layout() {
  const { member } = useGate();
  const signInHref = useSignInHref();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ title: "Place", headerShown: false }} />
      <Stack.Screen name="menu" options={{ title: "Menu" }} />
      <Stack.Screen name="contact" options={{ title: "Contact" }} />
      <Stack.Protected guard={member} redirectTo={signInHref}>
        {/* Offers draws its own black header (MESITA-5113, MESITA-5102). */}
        <Stack.Screen name="offers" options={{ title: "Offers", headerShown: false }} />
        {/* Premier's Upgrade page, a member's (MESITA-6289, the web's /place/<id>/upgrade). */}
        <Stack.Screen name="upgrade" options={{ title: "Upgrade" }} />
      </Stack.Protected>
    </Stack>
  );
}
