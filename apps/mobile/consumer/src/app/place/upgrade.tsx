import { Redirect, useRouter } from "expo-router";

import { UpgradeFindScreen } from "@/features/discovery/screens/upgrade-find-screen";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // MESITA-7700: Premier off, no Upgrade your place.
  if (!useCapabilities().premier) return <Redirect href="/" />;
  return <UpgradeFindScreen onAdd={(q) => router.push(q ? `/place/add?${new URLSearchParams({ q }).toString()}` : "/place/add")} />;
}
