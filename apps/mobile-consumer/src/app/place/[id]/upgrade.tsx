import { useLocalSearchParams, useRouter } from "expo-router";

import { UpgradeScreen } from "@/features/place/screens/upgrade-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, refill } = useLocalSearchParams<{ id: string; refill?: string }>();
  const router = useRouter();
  return (
    <UpgradeScreen
      placeId={typeof id === "string" ? id : ""}
      refill={typeof refill === "string" && refill ? refill : null}
      onSettled={() => router.setParams({ refill: undefined })}
    />
  );
}
