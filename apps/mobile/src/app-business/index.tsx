import { Redirect } from "expo-router";

import { useGate } from "@/features/auth";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Where Mesita Business opens: its frame, or Sign in. */
export default function Route() {
  const { signedIn } = useGate();
  return <Redirect href={signedIn ? "/business" : "/sign-in"} />;
}
