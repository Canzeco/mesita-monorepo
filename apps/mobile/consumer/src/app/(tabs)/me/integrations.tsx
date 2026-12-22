import { Redirect } from "expo-router";

import { useCapabilities } from "@/features/auth";
import { IntegrationsScreen } from "@/features/settings/screens/integrations-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  // MESITA-7700: the calendars hold reservations; off, the page is gone.
  if (!useCapabilities().reservations) return <Redirect href="/me" />;
  return <IntegrationsScreen />;
}
