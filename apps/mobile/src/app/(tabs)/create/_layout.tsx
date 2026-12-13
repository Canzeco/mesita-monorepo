import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The signed-out bar's Create tab (MESITA-6826): Create a place, under the
 *  bar. Its page is its own header (MESITA-6827), as on the web. */
export default function CreateLayout() {
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ title: "Create a place", headerShown: false }} />
    </Stack>
  );
}
