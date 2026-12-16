import { Stack } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Pay tab: its one page. What it opens is above the tabs (app/pay). */
export default function PayLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
