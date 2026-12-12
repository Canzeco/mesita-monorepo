import { useRouter } from "expo-router";

import { useGate } from "@/features/auth";
import { PhoneScreen } from "@/features/auth/screens/phone-screen";
import { OnboardingScreen } from "@/features/identity/screens/onboarding-screen";
import { MeScreen } from "@/features/settings/screens/me-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // Sign holds Me's slot until onboarding is done: the phone, or, for an
  // account that has one, the rest of the profile (the web's /sign, MESITA-5522).
  const { signedIn } = useGate();
  const sent = (phone: string) => router.push({ pathname: "/sign-in/code", params: { phone } });
  const go = (path: "/me/partners" | "/me/profile" | "/me/phone" | "/me/instagram" | "/me/notifications" | "/me/tickets" | "/me/saved" | "/me/plan" | "/me/settings") =>
    router.push(path);
  return (
    <MeScreen
      signIn={signedIn ? <OnboardingScreen /> : <PhoneScreen onSent={sent} />}
      nav={{
        onPartners: () => go("/me/partners"),
        onReservations: () => router.push({ pathname: "/me/tickets", params: { tab: "reservations" } }),
        onProfile: () => go("/me/profile"),
        onPhone: () => go("/me/phone"),
        onInstagram: () => go("/me/instagram"),
        onNotifications: () => go("/me/notifications"),
        onTickets: () => go("/me/tickets"),
        onSaved: () => go("/me/saved"),
        onPlan: () => go("/me/plan"),
        onSettings: () => go("/me/settings"),
        onBusiness: () => router.push("/business"),
      }}
    />
  );
}
