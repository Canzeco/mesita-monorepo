import { Stack } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Wallet tab: its one page. What it opens is above the tabs (app/wallet). */
export default function WalletTabLayout() {
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
