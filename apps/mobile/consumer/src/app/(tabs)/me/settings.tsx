import { useRouter } from "expo-router";

import { SettingsScreen } from "@/features/settings/screens/settings-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <SettingsScreen
      nav={{
        onIntegrations: () => router.push("/me/integrations"),
        onRefunds: () => router.push("/me/refunds"),
        onContact: () => router.push("/me/contact"),
        onSubscriptions: () => router.push("/me/plan"),
        onPhone: () => router.push("/me/phone"),
        onShare: () => router.push("/me/share"),
        onDelete: () => router.push("/me/delete"),
      }}
    />
  );
}
