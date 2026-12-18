import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function HomeLayout() {
  const t = useT();
  return (
    <Stack screenOptions={headerOptions}>
      {/* Light status bar over Home's dark header row (MESITA-6503). */}
      <Stack.Screen name="index" options={{ title: t("app.label.home"), headerShown: false, statusBarStyle: "dark" }} />
    </Stack>
  );
}
