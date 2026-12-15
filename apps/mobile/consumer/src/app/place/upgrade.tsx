import { useRouter } from "expo-router";

import { UpgradeFindScreen } from "@/features/discovery/screens/upgrade-find-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return <UpgradeFindScreen onAdd={(q) => router.push(q ? `/place/add?${new URLSearchParams({ q }).toString()}` : "/place/add")} />;
}
