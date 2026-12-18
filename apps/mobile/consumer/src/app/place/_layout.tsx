import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A place, Create a place and Find your place: a member's, like the whole app. */
export default function Layout() {
  const t = useT();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="[id]" options={{ headerShown: false }} />
      {/* Add a place in three pages (MESITA-7138): find it, see it and pick,
          then the referral code and Pay. */}
      <Stack.Screen name="add" options={{ title: t("place.label.addAPlace") }} />
      <Stack.Screen name="add-place" options={{ title: t("place.label.addAPlace") }} />
      <Stack.Screen name="add-pay" options={{ title: t("place.label.checkout") }} />
      {/* Back from paying to add a place (MESITA-6289). */}
      <Stack.Screen name="add-done" options={{ title: t("place.label.addAPlace") }} />
      {/* Home's Upgrade your place (MESITA-6469): find it, then its claim. */}
      <Stack.Screen name="upgrade" options={{ title: t("place.label.upgradeYourPlace") }} />
    </Stack>
  );
}
