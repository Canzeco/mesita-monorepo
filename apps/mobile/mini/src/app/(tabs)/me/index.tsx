import { useRouter } from "expo-router";

import { MiniBand } from "@/features/notifications";
import { MeScreen } from "@/features/settings/screens/me-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const go = (path: "/me/profile" | "/me/instagram" | "/me/notifications" | "/me/reservations" | "/tickets" | "/pay/methods" | "/me/settings" | "/me/feedback") =>
    router.push(path);
  return (
    <MeScreen
      band={<MiniBand active="me" />}
      nav={{
        onReservations: () => go("/me/reservations"),
        onProfile: () => go("/me/profile"),
        onInstagram: () => go("/me/instagram"),
        onNotifications: () => go("/me/notifications"),
        onTickets: () => go("/tickets"),
        onMethod: () => go("/pay/methods"),
        onFeedback: () => go("/me/feedback"),
        onSettings: () => go("/me/settings"),
      }}
    />
  );
}
