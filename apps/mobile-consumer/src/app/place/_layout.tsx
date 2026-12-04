import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useGate } from "@/features/auth";

/** Adding a place is a member's (MESITA-5511, the web's /search/add). */
export default function Layout() {
  const { member } = useGate();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="[id]" options={{ headerShown: false }} />
      <Stack.Protected guard={member} redirectTo="/sign-in">
        <Stack.Screen name="add" options={{ title: "Add a place" }} />
      </Stack.Protected>
    </Stack>
  );
}
