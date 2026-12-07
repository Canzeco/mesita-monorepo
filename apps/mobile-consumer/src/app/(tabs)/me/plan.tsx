import { useLocalSearchParams, useRouter } from "expo-router";

import { PlanScreen } from "@/features/settings/screens/plan-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { plan } = useLocalSearchParams<{ plan?: string }>();
  const router = useRouter();
  return <PlanScreen sessionId={plan ?? null} onSession={(id) => router.setParams({ plan: id ?? undefined })} />;
}
