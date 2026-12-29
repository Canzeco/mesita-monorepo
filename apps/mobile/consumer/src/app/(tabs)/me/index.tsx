import { useRouter } from "expo-router";

import { DISCOVERY_IN_BAR } from "@/features/auth";
import { useActiveLocation } from "@/features/discovery";
import { MeScreen } from "@/features/settings/screens/me-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { openHome } = useActiveLocation();
  const go = (path: "/me/partners" | "/me/profile" | "/me/instagram" | "/me/notifications" | "/me/reservations" | "/tickets" | "/me/saved" | "/me/settings" | "/me/feedback") =>
    router.push(path);
  return (
    <MeScreen
      nav={{
        onPartners: () => go("/me/partners"),
        onReservations: () => go("/me/reservations"),
        onProfile: () => go("/me/profile"),
        onInstagram: () => go("/me/instagram"),
        onNotifications: () => go("/me/notifications"),
        onTickets: () => go("/tickets"),
        onSaved: () => go("/me/saved"),
        onFeedback: () => go("/me/feedback"),
        onSettings: () => go("/me/settings"),
        // Home opens on Nearby, as from the bar (MESITA-6251).
        ...(DISCOVERY_IN_BAR
          ? {}
          : {
              onDiscovery: () => {
                openHome();
                router.push("/me/discovery");
              },
            }),
      }}
    />
  );
}
