import { Redirect } from "expo-router";

import { useCapabilities } from "@/features/auth";
import { PartnersScreen } from "@/features/settings/screens/partners-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  // MESITA-7724: a referral earns from Payments; off, back to Me.
  if (!useCapabilities().payments) return <Redirect href="/me" />;
  return <PartnersScreen />;
}
