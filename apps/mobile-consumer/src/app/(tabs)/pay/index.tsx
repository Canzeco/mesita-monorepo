import { useLocalSearchParams, useRouter } from "expo-router";

import { useGate, useSignInHref } from "@/features/auth";
import { PayScreen } from "@/features/pay/screens/pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { member } = useGate();
  const signInHref = useSignInHref();
  // The web's /wallet?tab=prepay|pay (MESITA-5197): the list that tile opens.
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return (
    <PayScreen
      signedIn={member}
      initialDoor={tab === "prepay" || tab === "pay" ? tab : null}
      onSignIn={() => router.push(signInHref)}
      // Buy Credits lands on the place's Offers (the web's prepayPath).
      onPlace={(id) => router.push({ pathname: "/place/[id]/offers", params: { id } })}
      onCode={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onCard={(id) => router.push({ pathname: "/wallet/place/[id]", params: { id } })}
      onMethod={() => router.push("/me/card")}
      onTickets={() => router.push("/me/tickets")}
    />
  );
}
