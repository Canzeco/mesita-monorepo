import { useRouter } from "expo-router";

import { AddCardScreen } from "@/features/settings/screens/add-card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return <AddCardScreen onSaved={() => router.back()} />;
}
