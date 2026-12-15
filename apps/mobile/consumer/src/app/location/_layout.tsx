import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

// THE LOCATION PAGES (MESITA-6940): a page and its Save an address page,
// each with the drawn header and its Back, never a window over Home.
export default function Layout() {
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ title: "Location" }} />
      <Stack.Screen name="save" options={{ title: "Save an address" }} />
    </Stack>
  );
}
