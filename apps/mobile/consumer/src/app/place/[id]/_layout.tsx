import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useT } from "@/lib/i18n/useT";
import { usePlaceT } from "@/lib/i18n/place-catalog";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A place and its pages. */
export default function Layout() {
  const t = useT();
  const pt = usePlaceT();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ title: t("place.label.place"), headerShown: false }} />
      <Stack.Screen name="menu" options={{ title: t("app.label.menu") }} />
      <Stack.Screen name="contact" options={{ title: t("app.label.contact") }} />
      {/* Offers draws the one header itself (MESITA-6794). */}
      <Stack.Screen name="offers" options={{ title: pt("wordOffers"), headerShown: false }} />
      {/* Premier's Upgrade page (MESITA-6289, the web's /place/<id>/upgrade). */}
      <Stack.Screen name="upgrade" options={{ title: t("place.label.upgrade") }} />
      <Stack.Screen name="report" options={{ title: t("place.label.report") }} />
    </Stack>
  );
}
