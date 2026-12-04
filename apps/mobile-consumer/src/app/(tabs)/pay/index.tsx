import { useRouter } from "expo-router";

import { useGate, useSignInHref } from "@/features/auth";
import { PayScreen } from "@/features/pay/screens/pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { member } = useGate();
  const signInHref = useSignInHref();
  return (
    <PayScreen
      signedIn={member}
      onSignIn={() => router.push(signInHref)}
      onPlace={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
      onCode={(id) => router.push({ pathname: "/pay/code", params: { placeId: id } })}
      onTickets={() => router.push("/me/tickets")}
    />
  );
}
