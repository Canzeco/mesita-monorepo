import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { SETTINGS_VIEWS, settingsHref } from "@/features/business";
import { SettingsScreen } from "@/features/business/screens/settings-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// Settings' sub-pages (the web's /settings/<view>, MESITA-7660): Team and
// Place. The web's /settings/terminate is a row of Place here
// (MESITA-7751). An unknown view opens Team.
export default function Route() {
  const { placeId, view } = useLocalSearchParams<{ placeId: string; view: string }>();
  const known = SETTINGS_VIEWS.find((v) => v === view);
  if (view === "terminate") return <Redirect href={settingsHref(placeId, "place") as Href} />;
  if (!known) return <Redirect href={settingsHref(placeId, "team") as Href} />;
  return <SettingsScreen placeId={placeId} view={known} />;
}
