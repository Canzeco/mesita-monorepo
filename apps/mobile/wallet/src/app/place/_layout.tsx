import { Stack } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Buy Credits at one of the guest's places, and Add this card. Mesita Wallet has no
 *  page for a place itself: its card in the Wallet is that. */
export default function Layout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
