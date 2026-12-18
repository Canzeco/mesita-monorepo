import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A place and its pages. */
export default function Layout() {
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ title: "Place", headerShown: false }} />
      <Stack.Screen name="menu" options={{ title: "Menu" }} />
      <Stack.Screen name="contact" options={{ title: "Contact" }} />
      {/* Offers draws the one header itself (MESITA-6794). */}
      <Stack.Screen name="offers" options={{ title: "Offers", headerShown: false }} />
      {/* Premier's Upgrade page (MESITA-6289, the web's /place/<id>/upgrade). */}
      <Stack.Screen name="upgrade" options={{ title: "Upgrade" }} />
      <Stack.Screen name="report" options={{ title: "Report" }} />
    </Stack>
  );
}
