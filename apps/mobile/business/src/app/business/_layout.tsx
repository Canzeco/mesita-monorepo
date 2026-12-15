import { Stack } from "expo-router";

import { BusinessFrame } from "@/features/business/screens/frame-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// THE BUSINESS SIDE (docs/mobile-app/business-side.md): one screen over the guest tabs, its own stack
// under the frame's top bar and side menu. A menu row replaces the page, so
// Back never walks the menu's history; Claim is pushed.
export default function Layout() {
  return (
    <BusinessFrame>
      <Stack screenOptions={{ headerShown: false, animation: "none" }}>
        <Stack.Screen name="claim/[placeId]" options={{ animation: "default" }} />
      </Stack>
    </BusinessFrame>
  );
}
