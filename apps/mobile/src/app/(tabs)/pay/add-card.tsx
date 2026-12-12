import { useRouter } from "expo-router";

import { AddCardScreen } from "@/features/settings/screens/add-card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Add card over a bid (MESITA-6763): Me's own Add card screen, in Pay's
 *  stack, so Back and a saved card return to the bid. Me's copy is in another
 *  tab, and Back from another tab goes Home. */
export default function Route() {
  const router = useRouter();
  return <AddCardScreen onSaved={() => router.back()} />;
}
