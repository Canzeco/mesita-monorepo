import { Redirect, Stack, useSegments } from "expo-router";

import { taskHeaderOptions } from "@/components/header";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A link straight to one ticket has Tickets beneath it. */
export const unstable_settings = { anchor: "index" };

/** TICKETS IS ITS OWN PLACE (Pato, MESITA-7135): neither Me's nor Pay's, over
 *  the whole screen with no bottom bar; both tabs have a button to it, and
 *  Back returns to the one used. Tickets and each ticket draw the one header
 *  themselves (MESITA-6794). */
export default function Layout() {
  const t = useT();
  // Payments off (MESITA-7724), a ticket the guest holds still opens, with no
  // button that starts another. A referral earns from Payments: it does not.
  const page = (useSegments() as string[]).at(-1);
  if (!useCapabilities().payments && page === "referral") return <Redirect href="/me" />;
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="visit" options={{ headerShown: false }} />
      <Stack.Screen name="credit" options={{ headerShown: false }} />
      <Stack.Screen name="bid" options={{ headerShown: false }} />
      <Stack.Screen name="gift" options={{ headerShown: false }} />
      <Stack.Screen name="referral" options={{ headerShown: false }} />
      <Stack.Screen name="refund" options={{ headerShown: false }} />
      <Stack.Screen name="report" options={{ title: t("tickets.label.getHelp") }} />
      <Stack.Screen name="receipt" options={{ title: t("tickets.label.receipt") }} />
    </Stack>
  );
}
