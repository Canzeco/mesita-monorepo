import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { addedCards } from "@/features/pay";
import { AddCardScreen } from "@/features/settings/screens/add-card-screen";

import { useCapabilities } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Add card (MESITA-7181): Stripe's card sheet over the page that asked, Payment
 *  methods, a bid, a bill or Buy Credits, which stays in view behind it. Opened
 *  from a bill, the new card is the one that bill uses (MESITA-6785). */
export default function Route() {
  const router = useRouter();
  const { billId } = useLocalSearchParams<{ billId?: string }>();
  // MESITA-7700: a saved card pays only Payments' products. An open bill can
  // still take one (MESITA-7724).
  if (!useCapabilities().payments && !billId) return <Redirect href="/" />;
  return (
    <AddCardScreen
      onClose={() => router.back()}
      onSaved={(cardId) => {
        if (billId) addedCards.put(billId, cardId);
        router.back();
      }}
    />
  );
}
