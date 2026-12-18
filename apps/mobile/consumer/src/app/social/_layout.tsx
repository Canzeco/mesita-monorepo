import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Layout() {
  const t = useT();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="person" options={{ title: "" }} />
      <Stack.Screen name="report" options={{ title: t("social.label.report") }} />
    </Stack>
  );
}
