import { useRouter } from "expo-router";

import { MeScreen } from "@/features/settings/screens/me-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const go = (path: "/me/partners" | "/me/profile" | "/me/phone" | "/me/instagram" | "/me/notifications" | "/me/reservations" | "/tickets" | "/me/saved" | "/me/plan" | "/me/settings" | "/me/feedback") =>
    router.push(path);
  return (
    <MeScreen
      nav={{
        onPartners: () => go("/me/partners"),
        onReservations: () => go("/me/reservations"),
        onProfile: () => go("/me/profile"),
        onPhone: () => go("/me/phone"),
        onInstagram: () => go("/me/instagram"),
        onNotifications: () => go("/me/notifications"),
        onTickets: () => go("/tickets"),
        onSaved: () => go("/me/saved"),
        onPlan: () => go("/me/plan"),
        onFeedback: () => go("/me/feedback"),
        onSettings: () => go("/me/settings"),
      }}
    />
  );
}
