import { useRouter } from "expo-router";

import { AddCardScreen } from "@/features/settings/screens/add-card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Add card (MESITA-7181): Stripe's card sheet over the page that asked, Payment
 *  methods, a bid or Buy Credits, which stays in view behind it. */
export default function Route() {
  const router = useRouter();
  return <AddCardScreen onClose={() => router.back()} onSaved={() => router.back()} />;
}
