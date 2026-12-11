import { useRouter } from "expo-router";

import { IntegrationsScreen } from "@/features/settings/screens/integrations-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return <IntegrationsScreen onCalendar={() => router.navigate({ pathname: "/me/bookings", params: { half: "calendar" } })} />;
}
