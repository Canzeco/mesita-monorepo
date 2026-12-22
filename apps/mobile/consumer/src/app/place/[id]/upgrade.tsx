import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { UpgradeScreen } from "@/features/place/screens/upgrade-screen";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id, refill, flow } = useLocalSearchParams<{ id: string; refill?: string; flow?: string }>();
  const router = useRouter();
  // MESITA-7700: Premier off, no Upgrade page; the place itself.
  if (!useCapabilities().premier) return <Redirect href={{ pathname: "/place/[id]", params: { id: typeof id === "string" ? id : "" } }} />;
  return (
    <UpgradeScreen
      placeId={typeof id === "string" ? id : ""}
      refill={typeof refill === "string" && refill ? refill : null}
      flowId={typeof flow === "string" && flow ? flow : null}
      onSettled={() => router.setParams({ refill: undefined })}
    />
  );
}
