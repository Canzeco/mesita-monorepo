import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function HomeLayout() {
  const t = useT();
  return (
    <Stack screenOptions={headerOptions}>
      {/* Dark words over Home's white band (MESITA-6967). */}
      <Stack.Screen name="index" options={{ title: t("app.label.guide"), headerShown: false, statusBarStyle: "dark" }} />
    </Stack>
  );
}
