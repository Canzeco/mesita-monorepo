import { useRouter } from "expo-router";

import { useSignInHref } from "@/features/auth";
import { LocationScreen } from "@/features/discovery/screens/location-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const signInHref = useSignInHref();
  return <LocationScreen onDone={() => router.back()} onSignIn={() => router.replace(signInHref)} />;
}
