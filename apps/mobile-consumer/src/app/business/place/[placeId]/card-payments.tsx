import { useLocalSearchParams } from "expo-router";

import { TAB_META } from "@/features/business";
import { ComingScreen } from "@/features/business/screens/coming-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  const meta = TAB_META["card-payments"];
  return <ComingScreen title={meta.label} line={`tabs.${meta.line}`} webPath={`/places/${encodeURIComponent(placeId)}/money`} />;
}
