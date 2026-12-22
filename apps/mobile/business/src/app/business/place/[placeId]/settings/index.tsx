import { useLocalSearchParams } from "expo-router";

import { SettingsScreen } from "@/features/business/screens/settings-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// Settings with no sub-page named (the web's /settings, MESITA-7660): Team.
export default function Route() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return <SettingsScreen placeId={placeId} view="team" />;
}
