import { Stack } from "expo-router";

import { taskHeaderOptions } from "@/components/header";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function PayLayout() {
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* Pay Bill draws its own small header (MESITA-6786). */}
      <Stack.Screen name="code" options={{ headerShown: false }} />
      <Stack.Screen name="receipt" options={{ title: "Receipt" }} />
      {/* Bid Credits (MESITA-6543): Send a bid and the bid as it lives. */}
      <Stack.Screen name="bid" options={{ title: "Bid Credits" }} />
      <Stack.Screen name="bid-how" options={{ title: "How it works" }} />
      {/* Bids are off at launch: Pay's Bid Credits opens this page of how bids
          will work (MESITA-6839), pushed, never a sheet (MESITA-6959). */}
      <Stack.Screen name="bid-soon" options={{ title: "Bid Credits" }} />
      {/* Add a card from a bid; Back returns to the bid (MESITA-6763). */}
      <Stack.Screen name="add-card" options={{ title: "Add card" }} />
      {/* A friend's gift link (MESITA-5387): the title Send Gift's web page uses. */}
      <Stack.Screen name="gift/[token]" options={{ title: "Credit from a friend" }} />
    </Stack>
  );
}
