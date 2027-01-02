import { useRouter } from "expo-router";

import { MeScreen } from "@/features/settings/screens/me-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const go = (path: "/me/profile" | "/me/notifications" | "/me/reservations" | "/pay/methods" | "/me/settings") =>
    router.push(path);
  return (
    <MeScreen
      nav={{
        onReservations: () => go("/me/reservations"),
        onProfile: () => go("/me/profile"),
        onNotifications: () => go("/me/notifications"),
        onMethod: () => go("/pay/methods"),
        onSettings: () => go("/me/settings"),
      }}
    />
  );
}
