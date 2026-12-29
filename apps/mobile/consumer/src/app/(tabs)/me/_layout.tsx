import { Stack } from "expo-router";

import { headerOptions } from "@/components/header";
import { ME_PAGES } from "@/features/auth";
import { features } from "@/lib/app-features";
import { useT } from "@/lib/i18n/useT";
import i18n from "@/lib/i18n/config";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Me is always under a Me page (MESITA-6519): a link straight into one
 *  (Stripe's bank form returning to /me/partners, a notification, a deep link) lands
 *  with Me beneath it, so Back and the Me tab return to Me. */
export const unstable_settings = { anchor: "index" };

const TITLE: Record<string, string> = {
  get profile() { return i18n.t("app.label.profile"); },
  get phone() { return i18n.t("app.label.phone"); },
  get partners() { return i18n.t("app.label.referrals"); },
  get reservations() { return i18n.t("app.label.reservations"); },
  get bookings() { return i18n.t("app.label.reservations"); },
  get notifications() { return i18n.t("app.label.notifications"); },
  // While Mesita One is off (MESITA-6959) the page draws nothing and nothing links here;
  // Premier subscriptions are gone (MESITA-7304).
  get plan() { return i18n.t("app.label.subscriptions"); },
  get share() { return i18n.t("app.label.shareMesita"); },
  get settings() { return i18n.t("app.label.settings"); },
  get contact() { return i18n.t("app.label.contact"); },
  get feedback() { return i18n.t("app.label.feedback"); },
  get integrations() { return i18n.t("app.label.integrations"); },
  get calendar() { return i18n.t("app.label.calendar"); },
  instagram: "Instagram",
  get delete() { return i18n.t("app.label.deleteAccount"); },
  get saved() { return i18n.t("app.label.liked"); },
  discovery: "Discovery",
  get guarantor() { return i18n.t("app.label.guarantor"); },
};

/** Me and its pages; the root layout lets only a member this far. */
export default function MeLayout() {
  const t = useT();
  return (
    <Stack screenOptions={headerOptions}>
      {/* Me's own page has no title bar: the dark header of the four tabs
          (MESITA-8122), or its card alone (Pato, 2026-12-16). The title is
          what Back says out loud. */}
      <Stack.Screen name="index" options={{ title: t("app.label.me"), headerShown: false, statusBarStyle: features.discoveryInBar ? "dark" : "light" }} />
      {/* Home and Search draw their own bar (discovery/_layout.tsx). */}
      <Stack.Screen name="discovery" options={{ title: TITLE.discovery, headerShown: false, statusBarStyle: "dark" }} />
      {ME_PAGES.filter((name) => name !== "discovery").map((name) => (
        <Stack.Screen key={name} name={name} options={{ title: TITLE[name] ?? name }} />
      ))}
    </Stack>
  );
}
