import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { ME_PAGES } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Me is always under a Me page (MESITA-6519): a link straight into one
 *  (Stripe's bank form returning to /me/partners, a notification, a deep link) lands
 *  with Me beneath it, so Back and the Me tab return to Me. */
export const unstable_settings = { anchor: "index" };

const TITLE: Record<string, string> = {
  profile: "Profile",
  phone: "Phone",
  partners: "Referrals",
  reservations: "Reservations",
  bookings: "Reservations",
  notifications: "Notifications",
  // While Mesita One is off (MESITA-6959) the page draws nothing and nothing links here;
  // Premier subscriptions are gone (MESITA-7304).
  plan: "Subscriptions",
  share: "Share Mesita",
  settings: "Settings",
  contact: "Contact",
  feedback: "Feedback",
  integrations: "Integrations",
  calendar: "Calendar",
  instagram: "Instagram",
  delete: "Delete account",
  saved: "Liked",
  guarantor: "Guarantor",
};

/** Me and its pages; the root layout lets only a member this far. */
export default function MeLayout() {
  return (
    <Stack screenOptions={headerOptions}>
      {/* Me's own page has no title bar: its card starts at the top (Pato,
          2026-12-16). The title is what Back says out loud. */}
      <Stack.Screen name="index" options={{ title: "Me", headerShown: false }} />
      {ME_PAGES.map((name) => (
        <Stack.Screen key={name} name={name} options={{ title: TITLE[name] ?? name }} />
      ))}
    </Stack>
  );
}
