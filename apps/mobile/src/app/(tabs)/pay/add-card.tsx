import { useLocalSearchParams, useRouter } from "expo-router";

import { addedCards } from "@/features/pay";
import { AddCardScreen } from "@/features/settings/screens/add-card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Add card over a bid (MESITA-6763) or a bill (MESITA-6785): Me's own Add
 *  card screen, in Pay's stack, so Back and a saved card return there. Me's
 *  copy is in another tab, and Back from another tab goes Home. Opened from a
 *  bill, the new card is the one that bill uses. */
export default function Route() {
  const router = useRouter();
  const { billId } = useLocalSearchParams<{ billId?: string }>();
  return (
    <AddCardScreen
      onSaved={(cardId) => {
        if (billId) addedCards.put(billId, cardId);
        router.back();
      }}
    />
  );
}
