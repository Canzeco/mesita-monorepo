import { Stack } from "expo-router";

import { taskHeaderOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** PAY'S PAGES (MESITA-7135): everything Pay opens, above the tabs, so each
 *  slides in from the right over the whole screen and Back returns to the
 *  page that opened it, Pay or any other. Pay itself is the tab. */
export default function Layout() {
  return (
    <Stack screenOptions={taskHeaderOptions}>
      {/* Pay Bill's and Buy Credits' lists, and the bill, draw their own header. */}
      <Stack.Screen name="places" options={{ headerShown: false }} />
      <Stack.Screen name="code" options={{ headerShown: false }} />
      <Stack.Screen name="methods" options={{ title: "Payment methods" }} />
      <Stack.Screen name="add-card" options={{ title: "Add card" }} />
      <Stack.Screen name="saved-card" options={{ title: "Card" }} />
      {/* Bid Credits (MESITA-6543): Send a bid and the bid as it lives. */}
      <Stack.Screen name="bid" options={{ title: "Bid Credits" }} />
      <Stack.Screen name="bid-how" options={{ title: "How it works" }} />
      {/* Bids are off at launch (MESITA-6839): how bids will work. */}
      <Stack.Screen name="bid-soon" options={{ title: "Bid Credits" }} />
      {/* A friend's gift link (MESITA-5387): the title Send Gift's web page uses. */}
      <Stack.Screen name="gift/[token]" options={{ title: "Credit from a friend" }} />
    </Stack>
  );
}
