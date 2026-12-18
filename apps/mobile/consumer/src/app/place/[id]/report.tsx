import { useLocalSearchParams, useRouter } from "expo-router";

import { ReportPlaceScreen } from "@/features/place/screens/report-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  return <ReportPlaceScreen placeId={typeof id === "string" ? id : ""} onDone={() => router.back()} />;
}
