import { useLocalSearchParams } from "expo-router";

import { GeneralScreen } from "@/features/business/screens/general-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <GeneralScreen placeId={placeId} />;
}
