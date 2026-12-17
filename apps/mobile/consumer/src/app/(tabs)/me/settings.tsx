import { useRouter } from "expo-router";

import { SettingsScreen } from "@/features/settings/screens/settings-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <SettingsScreen
      nav={{
        onIntegrations: () => router.push("/me/integrations"),
        onContact: () => router.push("/me/contact"),
        onShare: () => router.push("/me/share"),
        onDelete: () => router.push("/me/delete"),
      }}
    />
  );
}
