import { Redirect, Stack, useSegments } from "expo-router";

import { taskHeaderOptions } from "@/components/header";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** PAY'S PAGES (MESITA-7135): everything Pay opens, above the tabs, so each
 *  slides in from the right over the whole screen and Back returns to the
 *  page that opened it, Pay or any other. Pay itself is the tab. */
export default function Layout() {
  const t = useT();
  // MESITA-7700: Payments off, none of Pay's pages opens, but for what is
  // already moving (MESITA-7724): a bill, which the code screen itself tells
  // from a new QR, and a friend's gift.
  const page = (useSegments() as string[]).at(-1);
  if (!useCapabilities().payments && page !== "code" && page !== "[token]") return <Redirect href="/" />;
  return (
    <Stack screenOptions={taskHeaderOptions}>
      {/* Pay Bill's and Buy Credits' lists, under Pay's dark header, and the bill draw their own. */}
      <Stack.Screen name="places" options={{ headerShown: false, statusBarStyle: "light" }} />
      <Stack.Screen name="code" options={{ headerShown: false }} />
      <Stack.Screen name="methods" options={{ title: t("pay.label.paymentMethods") }} />
      <Stack.Screen name="saved-card" options={{ title: t("app.label.card") }} />
      {/* Bid Credits (MESITA-6543): Send a bid and the bid as it lives. */}
      <Stack.Screen name="bid" options={{ title: t("pay.label.bidCredits") }} />
      <Stack.Screen name="bid-how" options={{ title: t("pay.label.howItWorks") }} />
      {/* A friend's gift link (MESITA-5387): the title Send Gift's web page uses. */}
      <Stack.Screen name="gift/[token]" options={{ title: t("pay.label.creditFromAFriend") }} />
    </Stack>
  );
}
