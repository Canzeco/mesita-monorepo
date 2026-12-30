import { useRouter } from "expo-router";

import { useShareMesita } from "@/features/discovery";
import { SettingsScreen } from "@/features/settings/screens/settings-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const shareMesita = useShareMesita();
  return (
    <SettingsScreen
      nav={{
        onIntegrations: () => router.push("/me/integrations"),
        onContact: () => router.push("/me/contact"),
        onShare: () => void shareMesita(),
        onDelete: () => router.push("/me/delete"),
      }}
    />
  );
}
