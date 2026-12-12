import { Stack } from "expo-router";

import { headerOptions, taskHeaderOptions } from "@/components/header";
import { ME_PAGES, useGate } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Me is always under a Me page (MESITA-6519): a link straight into one
 *  (Stripe's return to /me/partners, a notification, a deep link) lands
 *  with Me beneath it, so Back and the Me tab return to Me. */
export const unstable_settings = { anchor: "index" };

const TITLE: Record<string, string> = {
  profile: "Profile",
  phone: "Phone",
  partners: "Referrals",
  reservations: "Reservations",
  bookings: "Reservations",
  notifications: "Notifications",
  card: "Payment methods",
  "add-card": "Add card",
  "saved-card": "Card",
  plan: "Plan",
  share: "Share Mesita",
  settings: "Settings",
  contact: "Contact",
  refunds: "Refunds",
  integrations: "Integrations",
  calendar: "Calendar",
  instagram: "Instagram",
  delete: "Delete account",
  saved: "Liked",
};

/** The card pages are Pay's, so they wear its header. */
const CARDS = new Set<string>(["card", "add-card", "saved-card"]);
const OWN_HEADER = new Set<string>(["tickets", "credit", "visit", "gift", "bid"]);

/** Every Me page but index is a member's. */
export default function MeLayout() {
  const { member } = useGate();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" options={{ title: "Me", headerShown: member, statusBarStyle: member ? "dark" : "light" }} />
      <Stack.Protected guard={member}>
        {ME_PAGES.filter((name) => !OWN_HEADER.has(name)).map((name) => (
          <Stack.Screen key={name} name={name} options={{ title: TITLE[name] ?? name, ...(CARDS.has(name) ? { header: taskHeaderOptions.header } : {}) }} />
        ))}
        {/* Tickets and each ticket draw the one header themselves, a ticket with
            its steps (MESITA-6794). */}
        <Stack.Screen name="tickets" options={{ title: "Tickets", headerShown: false }} />
        <Stack.Screen name="credit" options={{ title: "Voucher", headerShown: false }} />
        <Stack.Screen name="visit" options={{ title: "Visit", headerShown: false }} />
        <Stack.Screen name="gift" options={{ title: "Gift", headerShown: false }} />
        <Stack.Screen name="bid" options={{ title: "Bid", headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
