import { useLocalSearchParams, useRouter } from "expo-router";

import { UpgradeScreen } from "@/features/place/screens/upgrade-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, refill, flow } = useLocalSearchParams<{ id: string; refill?: string; flow?: string }>();
  const router = useRouter();
  return (
    <UpgradeScreen
      placeId={typeof id === "string" ? id : ""}
      refill={typeof refill === "string" && refill ? refill : null}
      flowId={typeof flow === "string" && flow ? flow : null}
      onSettled={() => router.setParams({ refill: undefined })}
    />
  );
}
