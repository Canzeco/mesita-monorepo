import { Stack } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Wallet: its one page, under Mesita Wallet's dark header. What it opens is above the tabs. */
export default function WalletTabLayout() {
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
