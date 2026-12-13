import { useRouter } from "expo-router";

import { signInAsBusiness, signOut } from "@/features/auth";
import { GoogleScreen } from "@/features/business/screens/google-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <GoogleScreen
      onSignInInstead={() => {
        void signOut().then(() => signInAsBusiness());
      }}
      onSignOut={() => {
        void signOut().finally(() => router.replace("/"));
      }}
    />
  );
}
