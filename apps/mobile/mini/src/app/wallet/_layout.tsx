import { Redirect, Stack, useSegments } from "expo-router";

import { taskHeaderOptions } from "@/components/header";
import { useCapabilities, useSession } from "@/features/auth";
import { midBuy } from "@/features/pay";
import { useT } from "@/lib/i18n/useT";

export { RouteError as ErrorBoundary } from "@/features/auth";

// The Wallet's own pages (MESITA-5428): a member's only (ROUTE_GROUPS).
export default function Layout() {
  const t = useT();
  // Payments off, nothing is bought or sent; a card and its visits stay.
  // MESITA-7728: except the buy screen of a guest who is mid-purchase, which
  // stays so that purchase can be finished or checked. What it may do is the
  // server's answer: a new buy from there is refused at the door.
  const page = (useSegments() as string[]).at(-1);
  const { guestId } = useSession();
  const payments = useCapabilities().payments;
  if (!payments && (page === "send" || (page === "buy" && !midBuy(guestId)))) return <Redirect href="/" />;
  return (
    <Stack screenOptions={taskHeaderOptions}>
      <Stack.Screen name="send" options={{ title: t("pay.label.giftCredits"), headerShown: false }} />
      <Stack.Screen name="place/[id]/index" options={{ title: t("app.label.credits"), headerShown: false }} />
      <Stack.Screen name="place/[id]/visits" options={{ headerShown: false }} />
      <Stack.Screen name="place/[id]/send" options={{ title: t("pay.label.sendGift") }} />
      <Stack.Screen name="place/[id]/buy" options={{ title: t("app.label.buyCredits") }} />
    </Stack>
  );
}
